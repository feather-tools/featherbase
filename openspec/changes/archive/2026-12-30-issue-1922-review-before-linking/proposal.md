## Why

A consultant's login was linked to an employee whose name read alike. The screen offered one name, linked it in one click, and said nothing about the login's email being at another company (#1922).

## What Changes

- The Link MotherDuck Accounts screen becomes a review queue: the login, everyone it may belong to, and checks in plain words. Picking links nothing until it is saved.
- An employee the checks disagree with is saved only with a reason. A login nobody in the company uses is marked External Consultant, Shared Login or Service Account.
- Questions are comments on the account's record, which now takes them.
- Why, who asked and the ticket are told in the account's own history, beside the change.
- A new Table, Group Email Domains: which domains are the group's own, and whose.
- A new setting, MotherDuck roles for staff.

## Capabilities

### New Capabilities

### Modified Capabilities

- `motherduck-accounts`: a login is reviewed before it is linked.

## Impact

- Migration 0236, `motherduck-review.ts`, the Link screen, the record's history (a `reason` entry).
- One click no longer links, and the keys 1 to 3 are gone.
- Until a site lists its domains, no email can be called an outside one; the screen says so.
- Only a System Manager reads MotherDuck Accounts, so anyone else asked in a comment needs the account shared with them.
