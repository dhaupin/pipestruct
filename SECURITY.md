# Security policy

pipestruct holds credentials and decides whether a privileged call may happen. A vulnerability here is a call that leaves when it should not, an authority an extension should not have, or a record that says something other than what happened.

## Supported versions

The 1.x line. 0.9.x is supported until the `v1.0.0` tag is cut and the registry serves 1.0.0.

## Reporting

Open a private [security advisory](https://github.com/dhaupin/pipestruct/security/advisories/new) on the repository. Do not open a public issue, and do not include a live credential in the report.

Include:

- the version (`npx pipestruct version`) and the platform,
- the smallest command, pack or event list that reproduces it,
- what you expected and what happened,
- whether a real credential or a live service was involved.

We will confirm receipt, work on a fix, and coordinate the disclosure with you. Please give us a reasonable window before publishing; a fix that ships with a receipt is worth more to every user than a race to a post.

## In scope

- A pipe that dials while unarmed, or a rendering that reaches the network without an injected transport.
- A staging tier that dials.
- A pack that escapes the surface gate, the sandbox, or the worker wire, or a worker that gets authority its init message did not grant.
- A refusal path that crashes or exits 70 instead of refusing with a registered code, on a file or value the caller named.
- A receipt, trace or audit that can be rewritten, forged, or made to pass a run it should find.
- A budget or ledger that can be refunded, a spend that can be forged, a lock that can be bypassed, or a quota shared by two runs that spends twice.
- A credential that can be made to appear in a receipt, a log line, an error detail or a process list.
- A header value or etag that can split a request or a response.
- A path that escapes its pack directory, or a pack entry that is loaded from outside the manifest's directory.
- A traversal through a named trace, events or ledger file.

## Out of scope

- A policy you disagree with. That is a design conversation, and the [pipe contract](docs/reference/pipe-contract.md) is where to have it.
- A pack that does something dangerous by design. A pack is policy; the frame grants what it may do, and the receipt says so.
- A vulnerability in a host that embeds a port (WordPress, PHP, a web server), unless the port's wiring is the cause.
- A missing retry, timeout or circuit breaker. The frame does not own the transport; those belong to the caller's code.
- A test that reaches the network. Nothing in this repository dials, and a test that does is a bug in the test.

## The rules a fix has to keep

- Nothing dials in a test. `http` and `forge` refuse while unarmed and refuse again when armed without an injected transport.
- A refusal is a registered code, never a stack trace and never an invented name.
- The trace is written before the effect.
- One receipt per decision.
- A budget that runs out defers; it never drops.

A report that finds one of those rules broken at a second door is exactly the kind of report this project wants. The hardening passes in [labs/TASKS.md](labs/TASKS.md) are the record of the same shape: a guard that is written and not wired is not a guard.
