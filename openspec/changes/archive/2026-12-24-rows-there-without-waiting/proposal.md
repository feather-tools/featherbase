## Why

Before a file's rows are added without a matching column, the server checks whether they are all there already. With few distinct values and a big Table it did so row by row in its own memory: 500 rows into 300,000 took 15 seconds, and nobody else got an answer meanwhile (#1861).

## What Changes

- The database compares the rows, all their values at once. No stored row is loaded for it.
- The check of one request's rows, 500 at a time, has 2 seconds. Past that the import goes on without the warning.
- A column whose values the file repeats is no longer looked up as a match, since it can't be one.

## Capabilities

### Modified Capabilities

- `spreadsheet-import`: the check keeps nobody waiting.

## Impact

`apps/server/src/actions/collection-import.ts`, `db.ts` (`withinTime`). No migration.
