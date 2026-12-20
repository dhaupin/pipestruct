"""A budget that survives a restart, in the same file format as the JS engine."""

import json
import os
import uuid

from .levers import Budget
from .refusals import Refusal, refuse

SCHEMA = 1


class FileLedger:
    def __init__(self, path):
        self.path = path

    def read(self):
        if not os.path.exists(self.path):
            return 0
        try:
            with open(self.path, encoding="utf-8") as handle:
                raw = handle.read()
        except OSError as error:
            refuse("ledger_corrupt", "%s: %s" % (self.path, error.strerror or error))
        try:
            parsed = json.loads(raw)
        except ValueError:
            refuse("ledger_corrupt", "%s: not JSON" % self.path)
        if parsed.get("schemaVersion") != SCHEMA:
            refuse("ledger_corrupt", "%s: schemaVersion %s, expected %s"
                   % (self.path, parsed.get("schemaVersion", "missing"), SCHEMA))
        spent = parsed.get("spent")
        if not isinstance(spent, int) or isinstance(spent, bool) or spent < 0:
            refuse("ledger_corrupt", "%s: spent %s" % (self.path, spent))
        return spent

    def write(self, spent):
        body = json.dumps({"schemaVersion": SCHEMA, "spent": spent}) + "\n"
        # A temp path per writer: two runs can share one ledger file, and a
        # fixed .tmp is a file they take turns tearing in half.
        temp = "%s.%d.%s.tmp" % (self.path, os.getpid(), uuid.uuid4().hex[:12])
        try:
            with open(temp, "w", encoding="utf-8") as handle:
                handle.write(body)
            os.replace(temp, self.path)
        except OSError as error:
            try:
                os.unlink(temp)
            except OSError:
                pass
            refuse("ledger_unwritable", "%s: %s" % (self.path, error.strerror or error))


class LedgerBudget(Budget):
    def __init__(self, limit, ledger):
        super().__init__(limit, ledger.read())
        self.ledger = ledger

    def spend(self, n=1):
        # The file records a count, so a count that is not a whole number of
        # calls writes a ledger the next read refuses as corrupt.
        if not isinstance(n, int) or isinstance(n, bool) or n < 1:
            refuse("bad_spend", "a spend is a positive whole number of calls, got %s" % n)
        if self.spent + n > self.limit:
            return False
        # The write comes first: a spend counted in memory but not on disk is a
        # spend the next process repeats.
        try:
            self.ledger.write(self.spent + n)
        except Refusal:
            raise
        except Exception as error:  # noqa: BLE001 - any failure is unwritable
            refuse("ledger_unwritable", str(error))
        self.spent += n
        return True


def create_ledger_budget(limit, ledger):
    if not isinstance(limit, int) or isinstance(limit, bool) or limit < 0:
        refuse("bad_event", "budget limit must be a non-negative integer, got %s" % limit)
    return LedgerBudget(limit, ledger)
