import { randomBytes } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { PipeRefusal, assertOptions, readJsonFile, refuse, show, errorText } from './refusals.mjs';

// A budget that survives a restart. The in-memory lever is the default and the
// right choice for a single run; this is what an operator arms when a quota has
// to mean something across processes, because a budget that resets on restart
// is a budget that can be refunded by crashing.
//
// The file is a count, not a log. A log would be the better audit trail, but it
// would also be a second receipt store with its own truncation and rotation
// rules, and the receipts already carry who spent what. The count answers the
// only question a restart asks: how much of the quota is already gone.

const SCHEMA = 1;

// A ledger that cannot be read is not a fresh ledger. Every failure mode here
// refuses rather than starting at zero, because the zero case is the one an
// attacker wants and the one a crash produces.
// Two runs that share one ledger is the case a quota has to survive: ten
// matrix jobs each holding their own count spend the quota ten times over, and
// the wire sees every one of them. A lock is what makes the count shared, and
// the wait is bounded so a holder that died mid-spend refuses as `ledger_busy`
// instead of hanging the run.
const LOCK_WAIT_MS = 2_000;
const LOCK_STALE_MS = 5_000;
const LOCK_POLL_MS = 5;

// The spend is synchronous, so the wait is too. Atomics.wait parks the thread
// instead of spinning it, which matters when a fleet shares one ledger.
const SLEEP = new Int32Array(new SharedArrayBuffer(4));
const sleep = (ms) => {
  Atomics.wait(SLEEP, 0, 0, ms);
};

function acquire(lock, { waitMs, staleMs }) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      const fd = openSync(lock, 'wx');
      // The lock carries a token, not only a pid. A holder that finishes after
      // its lock was broken must not unlink the lock the next holder now owns,
      // because that would let a third run into a ledger a second run is still
      // writing.
      const token = `${process.pid}:${randomBytes(12).toString('hex')}`;
      try {
        writeSync(fd, token);
      } catch (error) {
        try { unlinkSync(lock); } catch { /* the open failed; there is no clean lock to leave */ }
        refuse('ledger_unwritable', `${lock}: ${error.code ?? errorText(error)}`);
      } finally {
        closeSync(fd);
      }
      return token;
    } catch (error) {
      if (error instanceof PipeRefusal) throw error;
      if (error.code !== 'EEXIST') refuse('ledger_unwritable', `${lock}: ${error.code ?? errorText(error)}`);
    }
    // A holder that died leaves its lock behind, and a lock nobody may break
    // is a ledger bricked by one crash. A lock whose pid is still alive is not
    // stale however old its mtime is, because a slow transaction outliving the
    // window is the one case where breaking it corrupts a live ledger.
    let heldByLive = false;
    try {
      const content = readFileSync(lock, 'utf8');
      const pid = Number.parseInt(String(content).split(':')[0], 10);
      if (Number.isInteger(pid) && pid > 0) {
        try {
          process.kill(pid, 0);
          heldByLive = true;
        } catch (error) {
          heldByLive = error.code !== 'ESRCH';
        }
      }
    } catch {
      // unreadable content is the old lock shape or a damaged file; the mtime
      // window still decides, and the deadline still bounds the wait.
    }
    try {
      if (!heldByLive && Date.now() - statSync(lock).mtimeMs > staleMs) {
        unlinkSync(lock);
        continue;
      }
    } catch {
      // The lock vanished, or it is a shape this process cannot remove. Either
      // way the wait still has a deadline: a stale lock that cannot be unlinked
      // used to spin here forever and turn a broken lock into a hung run.
    }
    if (Date.now() >= deadline) refuse('ledger_busy', `${lock}: another run held the ledger for ${waitMs}ms`);
    sleep(LOCK_POLL_MS);
  }
}

function release(lock, token) {
  let current;
  try {
    current = readFileSync(lock, 'utf8');
  } catch {
    return;
  }
  // A different token means the lock was broken as stale and acquired again.
  // This holder no longer owns it, so it does not remove it.
  if (current !== token) return;
  try {
    unlinkSync(lock);
  } catch {
    // the work is done; a stray lock is the smaller problem
  }
}

export function createFileLedger(path, options = {}) {
  const { waitMs = LOCK_WAIT_MS, staleMs = LOCK_STALE_MS } = assertOptions(options, 'createFileLedger');
  if (typeof path !== 'string' || path.length === 0) {
    refuse('bad_usage', 'a ledger names its file path');
  }
  if (!Number.isInteger(waitMs) || waitMs < 0) refuse('bad_usage', 'a ledger lock wait is a non-negative whole number of milliseconds');
  if (!Number.isInteger(staleMs) || staleMs < 1) refuse('bad_usage', 'a ledger lock lifetime is a positive whole number of milliseconds');
  // A missing directory is a first run, not a corrupt ledger. The lock and the
  // document both live beside this path, so create the parent once here rather
  // than letting the first acquire fail with ENOENT on a path the caller meant.
  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch (error) {
    refuse('ledger_unwritable', `${path}: ${error.code ?? errorText(error)}`);
  }
  const lock = `${path}.lock`;
  return {
    // The count is read and written inside one lock, so the pair is a
    // transaction rather than two runs reading zero and both writing one.
    transaction(fn) {
      if (typeof fn !== 'function') refuse('bad_usage', 'a ledger transaction is a function');
      const token = acquire(lock, { waitMs, staleMs });
      try {
        return fn();
      } finally {
        release(lock, token);
      }
    },

    read() {
      if (!existsSync(path)) return 0;
      const parsed = readJsonFile(path, 'ledger_corrupt', { noFollow: true }).value;
      if (parsed?.schemaVersion !== SCHEMA) {
        refuse('ledger_corrupt', `${path}: schemaVersion ${parsed?.schemaVersion ?? 'missing'}, expected ${SCHEMA}`);
      }
      if (!Number.isInteger(parsed.spent) || parsed.spent < 0) {
        refuse('ledger_corrupt', `${path}: spent ${parsed.spent}`);
      }
      return parsed.spent;
    },

    // Write then rename, so a crash mid-write leaves the previous count rather
    // than a half-written file that would read as corrupt on the next start.
    write(spent) {
      if (!Number.isInteger(spent) || spent < 0) {
        refuse('bad_usage', `a ledger count is a non-negative whole number of calls, got ${show(spent)}`);
      }
      const body = `${JSON.stringify({ schemaVersion: SCHEMA, spent })}\n`;
      // A temp path per writer, because two runs can share one ledger file and
      // a fixed `.tmp` is a file they take turns tearing in half.
      const temp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
      try {
        const fd = openSync(temp, 'w');
        try {
          writeSync(fd, body);
        } finally {
          closeSync(fd);
        }
        renameSync(temp, path);
      } catch (error) {
        try {
          unlinkSync(temp);
        } catch {
          // the write failed; a stray temp file is the second problem
        }
        refuse('ledger_unwritable', `${path}: ${error.code ?? errorText(error)}`);
      }
    },
  };
}

export function createLedgerBudget(options = {}) {
  const { limit, ledger } = assertOptions(options, 'createLedgerBudget');
  if (!Number.isInteger(limit) || limit < 0) {
    refuse('bad_event', `budget limit must be a non-negative integer, got ${show(limit)}`);
  }
  if (!ledger || typeof ledger.read !== 'function' || typeof ledger.write !== 'function') {
    refuse('bad_event', 'a ledger budget needs a ledger with read() and write()');
  }

  const readCount = () => {
    const value = ledger.read();
    if (!Number.isInteger(value) || value < 0) {
      refuse('ledger_corrupt', `a ledger read returned ${show(value)}, expected a non-negative whole number`);
    }
    return value;
  };
  let spent = readCount();

  return Object.freeze({
    limit,
    get spent() {
      return spent;
    },
    get remaining() {
      return Math.max(0, limit - spent);
    },
    get exhausted() {
      return spent >= limit;
    },
    spend(n = 1) {
      // The file records a count, so a count that is not a whole number of
      // calls writes a ledger the next read refuses as corrupt. That is a
      // quota bricked by one call, so the shape is checked before the write.
      if (!Number.isInteger(n) || n < 1) refuse('bad_spend', `a spend is a positive whole number of calls, got ${show(n)}`);

      // The count is re-read inside the transaction, because a cached count is
      // this process's memory of the ledger rather than the ledger. Two runs
      // sharing a file both read zero at start; without this they both write
      // one, and the quota they agreed to hold is spent twice.
      const commit = () => {
        const current = readCount();
        if (current + n > limit) {
          spent = current;
          return false;
        }
        // The write comes first. A spend that is counted in memory but not on
        // disk is a spend the next process will repeat, so a ledger that cannot
        // record it refuses instead of overspending. The wrapping lives here
        // rather than in the file ledger so the promise holds for any ledger an
        // operator supplies.
        try {
          ledger.write(current + n);
        } catch (error) {
          if (error instanceof PipeRefusal) throw error;
          refuse('ledger_unwritable', `${error.code ?? errorText(error)}`);
        }
        spent = current + n;
        return true;
      };

      return typeof ledger.transaction === 'function' ? ledger.transaction(commit) : commit();
    },
  });
}
