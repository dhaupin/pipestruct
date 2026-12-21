import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { ship, tokenProblems } = require('../scripts/ship-from-download.cjs');

const TOKEN = `npm_${'a'.repeat(40)}`;

const world = (t, { lock = true, pkg = { name: 'probe-pack', version: '0.1.0' }, files = {} } = {}) => {
  const base = mkdtempSync(join(tmpdir(), 'pipestruct-ship-'));
  const target = join(base, 'zip', 'probe-pack-main');
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, 'package.json'), JSON.stringify(pkg));
  if (lock) writeFileSync(join(target, 'package-lock.json'), '{}');
  for (const [name, body] of Object.entries(files)) writeFileSync(join(target, name), body);
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return { base, target, root: join(base, 'home', 'probe-pack-main') };
};

const recorder = () => {
  const calls = [];
  const run = (cmd, args, opts = {}) => {
    calls.push({ cmd, args, opts });
    return { status: 0 };
  };
  return { calls, run };
};

test('a target or a root the lane cannot use is refused by name', (t) => {
  const { target, root } = world(t);
  const missingTarget = ship({ root, token: TOKEN, run: recorder().run });
  assert.equal(missingTarget.code, 2);
  assert.match(missingTarget.out.join('\n'), /ship\[MISSING_TARGET\]/);

  const missingRoot = ship({ target, token: TOKEN, run: recorder().run });
  assert.equal(missingRoot.code, 2);
  assert.match(missingRoot.out.join('\n'), /ship\[MISSING_ROOT\]/);
});

test('a tree that is not a publishable package is refused before any install', (t) => {
  const { base } = world(t);
  const bare = join(base, 'bare');
  mkdirSync(bare, { recursive: true });
  const notPackage = ship({ target: bare, root: join(base, 'r1'), token: TOKEN, run: recorder().run });
  assert.equal(notPackage.code, 2);
  assert.match(notPackage.out.join('\n'), /ship\[NOT_A_PACKAGE_TREE\]/);

  const broken = join(base, 'broken');
  mkdirSync(broken, { recursive: true });
  writeFileSync(join(broken, 'package.json'), '{not json');
  const badJson = ship({ target: broken, root: join(base, 'r2'), token: TOKEN, run: recorder().run });
  assert.equal(badJson.code, 2);
  assert.match(badJson.out.join('\n'), /ship\[BAD_PACKAGE_JSON\]/);

  const nameless = join(base, 'nameless');
  mkdirSync(nameless, { recursive: true });
  writeFileSync(join(nameless, 'package.json'), JSON.stringify({ version: '0.1.0' }));
  const badName = ship({ target: nameless, root: join(base, 'r3'), token: TOKEN, run: recorder().run });
  assert.equal(badName.code, 2);
  assert.match(badName.out.join('\n'), /ship\[BAD_PACKAGE_NAME\]/);
});

test('a root on shared storage, the home itself, the target itself or an occupied folder is refused', (t) => {
  const { target, root, base } = world(t);

  const shared = ship({ target, root: '/storage/emulated/0/pipestruct-main', token: TOKEN, run: recorder().run });
  assert.equal(shared.code, 2);
  assert.match(shared.out.join('\n'), /ship\[SHARED_STORAGE_ROOT\]/);

  const home = ship({ target, root: homedir(), token: TOKEN, run: recorder().run });
  assert.equal(home.code, 2);
  assert.match(home.out.join('\n'), /ship\[HOME_ROOT\]/);

  const same = ship({ target, root: target, token: TOKEN, run: recorder().run });
  assert.equal(same.code, 2);
  assert.match(same.out.join('\n'), /ship\[ROOT_SAME_AS_TARGET\]/);

  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, 'occupied.txt'), 'here');
  const occupied = ship({ target, root, token: TOKEN, run: recorder().run });
  assert.equal(occupied.code, 2);
  const out = occupied.out.join('\n');
  assert.match(out, /ship\[ROOT_OCCUPIED\]/);
  assert.match(out, new RegExp(`rm -rf ${root.replaceAll('/', '\\/')}`));
  assert.deepEqual(readdirSync(root), ['occupied.txt'], 'the lane never deletes on its own');
  assert.ok(existsSync(base));
});

test('the token is expanded at publish time, never written, and the npmrc is unlinked', (t) => {
  const { target, root } = world(t);
  let seen = null;
  const calls = [];
  const run = (cmd, args, opts = {}) => {
    calls.push({ cmd, args, opts });
    if (args[0] === 'publish') {
      seen = {
        args: [...args],
        env: { ...opts.env },
        npmrc: readFileSync(join(root, '.npmrc'), 'utf8'),
      };
    }
    return { status: 0 };
  };

  const logs = [];
  const result = ship({ target, root, dryRun: true, token: TOKEN, run, log: (line) => logs.push(line) });
  assert.equal(result.code, 0);
  assert.deepEqual(calls[0].args, ['ci']);
  assert.equal(calls[0].opts.cwd, root);
  assert.deepEqual(seen.args, ['publish', '--dry-run']);
  assert.equal(seen.env.NPM_TOKEN, TOKEN);
  assert.equal(seen.npmrc, '//registry.npmjs.org/:_authToken=${NPM_TOKEN}\n');
  assert.ok(!seen.npmrc.includes(TOKEN), 'the staged file carries the expansion, not the token');
  assert.ok(!existsSync(join(root, '.npmrc')), 'the npmrc is unlinked after the publish');
  assert.ok(!logs.join('\n').includes(TOKEN), 'the token never reaches the log');
  assert.match(logs.join('\n'), /ship: dry-run OK/);
});

test('a tree without a lockfile installs instead of ci, and a real publish names the artifact', (t) => {
  const { target, root } = world(t, { lock: false });
  const { calls, run } = recorder();
  const logs = [];
  const result = ship({ target, root, token: TOKEN, run, log: (line) => logs.push(line) });
  assert.equal(result.code, 0);
  assert.deepEqual(calls[0].args, ['install']);
  assert.deepEqual(calls[1].args, ['publish']);
  assert.match(logs.join('\n'), /ship: PUBLISHED probe-pack@0\.1\.0/);
});

test('a token that is absent, short or not an npm token is refused and nothing publishes', (t) => {
  const { base, target } = world(t);
  for (const [i, token] of [undefined, 'npm_short', 'not-a-token-but-long-enough-1234'].entries()) {
    const { calls, run } = recorder();
    const result = ship({ target, root: join(base, 'home', `probe-${i}`), token, run });
    assert.equal(result.code, 2);
    assert.match(result.out.join('\n'), /ship\[BAD_TOKEN\]/);
    assert.equal(calls.some((call) => call.args[0] === 'publish'), false);
  }
  assert.equal(tokenProblems(TOKEN), null);
  assert.match(tokenProblems('not-a-token-but-long-enough-1234'), /npm_/);
});

test('a failing publish surfaces npm\'s code and still removes the staged secret', (t) => {
  const { target, root } = world(t);
  const run = (cmd, args) => ({ status: args[0] === 'publish' ? 7 : 0 });
  const result = ship({ target, root, token: TOKEN, run });
  assert.equal(result.code, 7);
  assert.ok(!existsSync(join(root, '.npmrc')));
});

test('a target that already carries an npmrc is refused rather than clobbered', (t) => {
  const { target, root } = world(t, { files: { '.npmrc': 'registry=https://example.test/\n' } });
  const { calls, run } = recorder();
  const result = ship({ target, root, token: TOKEN, run });
  assert.equal(result.code, 2);
  assert.match(result.out.join('\n'), /ship\[NPMRC_EXISTS\]/);
  assert.equal(calls.some((call) => call.args[0] === 'publish'), false);
});

test('--clean removes only the staged root and leaves the target', (t) => {
  const { target, root } = world(t);
  const result = ship({ target, root, dryRun: true, clean: true, token: TOKEN, run: recorder().run });
  assert.equal(result.code, 0);
  assert.equal(existsSync(root), false);
  assert.ok(existsSync(join(target, 'package.json')), 'the zip-extracted tree is never touched');
});
