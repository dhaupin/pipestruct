# Errors

Mistakes made while building this, kept because the next session will make them again otherwise.

## A pack that decided correctly was blamed for a harness bug

The conditional cache pack returned SHAPED for the second read, and the test read HELD. The pack was right. The harness pushed a receipt in the loop and then pushed a second one from the settle path, so every forward appeared twice and the first read answered for the second.

The lesson is about ownership of the record. A decision and its settle are one receipt, not two events, so exactly one place may write it. The fix moved the receipt into each branch rather than leaving it above the switch.

## The audit rule was stricter than the policy

The first version of the last-write-wins check demanded that a coalescible key forward exactly once. That contradicts the force push exemption, which is a deliberate second forward for the same key.

The rule was wrong, not the pack. Last write wins means the effect that survives is the final write. Earlier forwards are legal when they are named exemptions. An audit that cannot express the policy it audits will be switched off by the first person it annoys, so it has to be exactly as strict as the contract and no stricter.

## A prose mention tripped the placeholder gate

Writing the literal placeholder token in `labs/TASKS.md` while describing the doctor made the doctor fail on that same file. The gate greps for the token and cannot tell prose from a stub.

The fix is to describe the placeholder without spelling it. The general lesson is that a blunt grep gate has to be written around in prose, and the workaround belongs in the doc so the next person does not rediscover it.

## The test glob would have run the fixtures

`node --test` treats everything under `test/` as a test file, so the good fixture pack would have been imported as a suite. Harmless in that case, misleading in general.

The test script names its globs instead, so the fixtures stay fixtures.
