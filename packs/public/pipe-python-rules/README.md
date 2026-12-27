# pipe-python-rules

A pipe pack decided by a Python child. The manifest names `worker.py` as its
entry, `worker.json` declares the child argv and the rules label, and
`rules.json` holds the decisions.

```bash
pipestruct run --pack packs/public/pipe-python-rules --events events.json --budget 100
```

The engine never imports `worker.py`. `packstruct lint` reports `entry-foreign`
for the non-ES entry, and `--deep` leaves execution to pipestruct. The parent
settles every decision exactly as it settles an in-process one, so the receipts
are the same shape a JavaScript pack produces. The child sees only the init
gate and one event at a time; it never receives the budget, the trace, the
rendering or a credential.

`rules.json` is a table. A rule matches on primitive equality, the first match
wins, and an event no rule matches takes the required `fallback`. The table is
validated when the child starts, not when the first event arrives.
