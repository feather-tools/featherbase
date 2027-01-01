## Why

One individual can end up as two people in Featherbase, because each new way of signing in makes a person when nothing ties it to one who is already there. Both records are then in use and both carry roles, so the individual sees half their work on each (#1952). A person's record can already point at the one that replaced it, and much of Featherbase skips a replaced record, but nothing could set that: there was no way to fold one record into another.

## What Changes

- A manager who has been given the right can merge one person's record into another. They pick the record to keep and see the two side by side first: name, email, ways of signing in, employee records, roles and last sign-in. Featherbase suggests keeping the one that has an employee record; the manager decides.
- Every way of signing in that the closed record had now opens the kept record, and no new person is made. Roles, access, shares, linked accounts and the records that named the closed person move to the kept one, once each.
- The closed record stays, switched off, and leads to the kept one. What it wrote or changed in the past still says so.
- Both records' Activity say who merged them and when. A merge can be undone: each record gets back what the merge moved, as far as it has not changed since, and the manager is told what was left.
- An assistant working for a manager can do the same.

## Capabilities

### New Capabilities

- `merging-people`: folding one person's record into another, what moves, who may, what is refused, and undoing it.

### Modified Capabilities

## Impact

- A new right on the Person Table, "Merge people", granted to a role like any other. A System Manager has it already.
- Sign-in, roles, Data Scopes, shares, MotherDuck accounts, and every Table with a column that names a person: their rows are re-pointed by the merge.
- The Person page's record actions and Activity; the row actions an assistant can run.
- One migration: the new right. The table that records merges has been there, unused, since the identifiers work (`person-resolution`); this change is its first writer. That older, wider design (groups of possible duplicates, a review screen, per-table access choices) stays open; its tasks note what this change delivered.
