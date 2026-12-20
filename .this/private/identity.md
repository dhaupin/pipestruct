# pipestruct

pipestruct is an engine for extensions that need to do dangerous things safely. It is a broker of privileged operations: an extension asks the frame for the dangerous part and never holds it. One zero-dependency harness throttles, coalesces, squashes, paces and budgets traffic, renders the same pipe as a virtual channel, a file, an HTTP call, a forge call or an out-of-process worker, and emits a receipt for every decision.

The npm package is `pipestruct`, the docs are at https://docs.creadev.org/pipestruct, and the site is https://pipestruct.creadev.org. The engine has no runtime dependencies and its ports are the reference for the contract, not the other way around.
