# pipe-secret-scan

A payload carrying a credential shape is refused before it reaches the network and before it lands in a history that cannot be rewritten.

- **Applies to** every event.
- **Refuses** with `secret_in_payload`, naming the pattern and the path and never the value.
- **Recognises named shapes only**: GitHub tokens and PATs, OpenAI keys, AWS access keys, Slack tokens, private key headers and JWTs. There is no entropy heuristic, because a false positive blocks a legitimate call and the cost is paid by whoever cannot ship.
- **Refuses an unreadable payload**: deeper than six levels or larger than five thousand nodes is `unscannable_payload`. A payload that cannot be scanned is not a payload that passed.

A refusal that echoes the secret is the leak it was trying to stop, so the detail carries only `pattern at path`.
