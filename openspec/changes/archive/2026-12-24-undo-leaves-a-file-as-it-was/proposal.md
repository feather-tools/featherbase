## Why

Undoing an acting-as session put a file back in its column, but whether people could open it went by who undid it (#1855). Undone by someone who may not read the restricted column, a photo stayed closed. Undone by someone who may, a restricted file that was closed before the session was opened.

## What Changes

- A change made while acting keeps which column each file it moved remembered before.
- Undo gives the file that column back, whoever undoes it.

## Capabilities

### Modified Capabilities

- `act-as`: undo leaves a file as open or closed as it was.

## Impact

`apps/server/src/act-as.ts`, `file-columns.ts`, `document.ts`. No migration: it is kept beside the row's values from before the change.
