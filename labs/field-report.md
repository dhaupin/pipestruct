# Field report: what a mature WordPress plugin already has

We wrote `guides/run-wordpress` before reading the site it was written for. Then we read it: `dhaupin/khf-wp`, a festival plugin that sells tickets, takes vendor signups and runs a gate check-in on shared hosting. This is what the reading changed.

## What we assumed

The runbook was built on four assumptions, and three were wrong.

| assumption | what was there |
|---|---|
| REST routes to classify | no REST routes at all: `register_rest_route` appears zero times |
| a WooCommerce cart, so cart fragments and the Store API | no WooCommerce: the string appears in a README and a QA fixture, nowhere in product code |
| a transient counter with a lost-update race | a compare-and-swap over the raw option row, sliding window, bounded retry |
| a limiter on the write flows only | that one was right, and it is the real gap |

## What the limiter actually is

`fm_rate_counter_append()` reads the option row, prunes hits outside the window, appends, and writes back with `UPDATE ... WHERE option_value = <the exact bytes it read>`. A loser writes nothing and retries against the winner's row. The timeout row is re-armed on every accepted append so a live window cannot be pruned out from under itself. It has been proven under load: twelve concurrent cold appends land exactly twelve, a sixteen-way burst admits twenty of twenty, and twelve simultaneous checks at a limit of three admit exactly three.

That is a **sliding** window, and ours is fixed. Against this codebase our ledger is a downgrade on the one axis that matters, and saying otherwise would have been the kind of claim this repository's fiction gate exists to catch.

## What that means for what we ship

- **The counter is not the product.** Any integrator who has been burned by a flood has already built one, and theirs may be better than ours. The ledger earns its place where there is no limiter at all, or where the limiter is a read-modify-write that loses hits, and the docs should say that instead of implying every site needs one.
- **The claim is the product.** One request does the work for a key and the rest read the answer. Nothing in that plugin does this for page renders, and it is the half a counter cannot provide.
- **The receipt is the product.** A counter tells you the current window. It does not tell you what happened at 10:04, and the question after a spike is always what happened at 10:04.
- **The phase split is the product.** A gate that cannot dial, an act that cannot decide, a witness that cannot rewrite. That is transferable to any codebase and it is not a library.

## The gap that was real

Every flood gate in that plugin is a **write** gate: vendor, workshop, ticket, volunteer, contact, portal login, portal consent, IPN. Nothing counts a public `GET`.

So a scraper running thirty devices against one address can read the ticket page all day and never be counted, and every read boots WordPress, runs the query and renders. That is the spike. It is a per-source hole rather than a crowd problem, and a read gate at `parse_request` closes it while the query is still unpaid for.

The proposal is on the issue rather than in a branch, because that repository runs a full wave protocol per change (band suite, red pre-fix control, pot, translations, battery), and a half-wave include would create work rather than remove it.

## The rule this gives us

Do not ship a capability claim that has not been checked against a real integrator. The runbook said "classify the routes" and then handed over a table for a site that did not have those routes, and an integrator reading it would have gone looking for endpoints that do not exist.

Two things followed, and both are in the shipped docs now:

- the WooCommerce class table is conditional, and the unconditional table is the one every site has (page view, form post, endpoint read, machine callback, admin traffic),
- there is a section on what to do when the site already has a limiter, which is the common case and the one where "add ours" is the wrong answer.

## What a gate cannot do

Recorded here because it is the part an operator is most likely to over-expect:

- **It does not help when the crowd is real.** A per-subject limit sheds a source. A thousand buyers arriving in one minute are a thousand well-behaved subjects. That needs a page cache or a proxy in front.
- **It does not stop the request arriving.** It stops the request from costing a boot, a query and a render.

## Two things a real site taught the gate, by running it

Reading khf-wp changed what we shipped. Running it changed it again.

**A limiter that is per-proxy is per-nobody.** Their `fm_rate_ip()` skips the
forwarded hops our own infrastructure appended and reads the one before. The
guard was `hops < count(chain)`, and a single reverse proxy appends exactly one
entry, so `hops == count` fell through to the peer, which is the proxy. Every
visitor shared one bucket: the eleventh write in a window was refused for the
whole site. One character (`<=`) fixed it, and the lesson generalises to us:
**an identity function is a security boundary, and it fails silently.** A rate
limit keyed on the wrong subject looks healthy in every test that uses one
client, which is every test written by the person who wrote the limiter.

**A gate that cannot be turned on cannot be measured.** The first read gate
design was one number, on by default. Counting a page view costs a write, so
that design pays for its protection on every request whether or not anything is
wrong. The shape that survived is three states: off, monitor (count and report,
never refuse), enforce. Monitor is what makes the number a measurement instead
of a guess, and it is what lets an operator turn the gate on before they know
their peak.

Both of those came from running the suite against a real WordPress, not from
reading the code. Stubs prove logic; only a live request proves the wiring.
