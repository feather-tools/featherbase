## Why

An import that stopped part-way was only remembered by the page it stopped in. After a reload, in another tab, or when the page was left while rows were on their way, picking the same file again added the rows already in a second time, unasked (#1759).

## What Changes

- An import is noted as begun before its first rows are sent, in the browser and for that person, and the note goes when the file is in.
- The question before adding the rows again says that an import of this file did not finish.

## Capabilities

### Modified Capabilities

- `spreadsheet-import`: a stopped import is remembered beyond the page.

## Impact

`packages/ui-kit/src/import/`, `apps/web/src/pages/ImportWizard.tsx`: the Admin and every app's page.
