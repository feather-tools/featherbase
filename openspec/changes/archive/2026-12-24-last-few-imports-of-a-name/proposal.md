## Why

Import a file, then another under the same name, then the first one corrected: nothing asked, since only the latest import of a name was compared (found in the review of #1759).

## What Changes

- A file is compared with the last five imports of its name and sheet, the latest first, in the same two seconds.

## Capabilities

### Modified Capabilities

- `spreadsheet-import`: a corrected file is known by any of the last few imports of its name.

## Impact

`apps/server/src/import-before.ts`, `packages/ui-kit/src/import/import-run.ts`. No migration.
