## Why

A System Manager linked a MotherDuck account to a person, then opened that person's Activity. It said only that the person was created: the link is a field of the account, so the change was kept in the account's history alone (#1942).

## What Changes

- When an account is linked to a person, unlinked, or moved to someone else, the Activity of each person it concerns gains a line: who did it, which account, and when.
- The lines are the same however it was done: the linking screen, the account's own form or the daily sync.
- The account's name opens the account. Someone who may not open the account is not told of it at all.
- The lines are nobody's work, so they never stop a person's record being deleted.

## Capabilities

### New Capabilities

### Modified Capabilities

- `motherduck-accounts`: a person's Activity says which accounts were linked and unlinked.

## Impact

- The MotherDuck Account Table's save hook, the record's history (a `motherduck_account` entry), and every screen that reads a record's history.
- No migration. Links made before this are not added to anyone's Activity, and the account's own history stays as it is.
- Only MotherDuck accounts: a line for every kind of link would flood some pages.
