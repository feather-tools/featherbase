## Why

In the Admin, an import whose connection drops part-way says "Import failed" though rows are in, and a later press adds them all again unasked. An app's page already says how many were sent and asks first. In both, the warning that a file's rows are already there stops once they are there twice (#1759).

## What Changes

- The Admin uses the app page's own logic for a stopped import: how many rows were sent, and asking before adding the file's rows again.
- Both warn that a file's rows are already there however many times they are there. Matching to change rows keeps its rule: a value held by two rows matches neither.
- The Admin no longer says "Import choices changed while checking" after a failure when nothing was changed.

## Capabilities

### Modified Capabilities
- `spreadsheet-import`: when adding a file's rows again is asked about.

## Impact

`collection-import.ts` (the analysis can count the rows already there), `packages/ui-kit/src/import/`, `ImportWizard.tsx`. No change to who may do what.
