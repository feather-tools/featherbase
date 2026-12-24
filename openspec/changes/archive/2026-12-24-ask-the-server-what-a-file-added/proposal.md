## Why

The browser alone remembered an import that stopped, so it was forgotten when the session ended, not noted when a new Table was made, and dropped when the server's yes was cut off. A file that went in but for its refused rows was not asked about at all (#1759). The server has every import on record: who, which Table, which file, which rows, and whether it was undone.

## What Changes

- Before adding a file's rows, the page asks the server whether this person already imported the file into the Table, and the question says which file, when and how many rows it added.
- An import keeps a digest of each sheet's contents, so the file is known under another name.
- The browser keeps only the run it is waiting for an answer to, for five minutes.

## Capabilities

### Modified Capabilities

- `spreadsheet-import`: a file already imported is asked about.

## Impact

`apps/server/src/import-before.ts`, the new action `:import-before`, `packages/ui-kit/src/import/`, `ImportWizard.tsx`. Migration 0228 adds the empty column `fingerprint` to Import Log.
