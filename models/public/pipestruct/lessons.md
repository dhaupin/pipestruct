# Lessons

Things learned that outlive the code.

## A policy engine that accepts any string cannot be audited

Closed vocabularies are the whole value. Verdicts, actions, operation classes and refusal codes are all closed sets, and a value outside the set is a refusal rather than a new kind of finding. The cost is that a genuinely new case needs a code, which is a small price for a ledger you can trust.

## Put the decision where the information is

A sleep in the caller is a decision made without knowing the queue, the budget or the class of the operation. The channel knows all three, so the decision belongs in the channel. This is the same argument as moving validation to the edge, applied to pacing.

## Write the record first

A trace assembled after the run is a summary, and a summary is what you get when you could not afford a record. Planning the entry before the effect means a crash leaves evidence rather than a gap.

## Honest non-verdicts keep the ledger clean

`skipped` and `unreadable` report without colouring a ledger, so a pipe that does not apply to an event does not have to pretend to a verdict. The alternative is a pipe that invents a HELD for work it never did.

## The safety invariant and the transparency promise can be the same fact

`staging` publishes and cannot dial. One rule buys both properties, which is why the tier exists at all. Look for these pairings before adding a second control.

## Test the failure, not just the success

Every property test states the failure it forbids and asserts the failure is refused. A green suite that only shows the happy path proves the code runs, not that it refuses.
