## Why

An account reads Removed and since when, and nobody can say later who asked for it or why. The change is made in MotherDuck; the daily sync only finds it (#1919).

## What Changes

- Each account the sync finds added, switched off, removed or back is kept as a change of that account: a new Table, MotherDuck Account Changes, shown on the account's record.
- The MotherDuck reviewer is told once a run, and says who asked and why on the Link MotherDuck Accounts screen, under Needs a reason.
- A ticket is asked for where our team made the change, and never required.
- Accounts already gone or switched off get one change each, to be explained by hand.

## Capabilities

### New Capabilities

### Modified Capabilities

- `motherduck-accounts`: a change is kept and explained.

## Impact

- Migration 0235, `motherduck-accounts.ts`, the Link screen. Featherbase still only reads MotherDuck.
- The agreed list of reasons has one more, Needs Access, for an account that was added: none of the others says why somebody got one.
