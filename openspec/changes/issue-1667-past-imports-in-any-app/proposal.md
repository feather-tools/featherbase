## Why

A person can now import a spreadsheet on an app's page, but looking back at past imports and undoing one still means going to the Admin (#1667). There, the history needs a grant on the import records, so someone who imported a wrong file can't find it again to take it back. An undo also names rows its caller can't read, and works on any import whose id is given.

## What Changes

- Under the import on an app's page, the person sees the past imports into that Table that they may see, opens one to see its rows, and undoes it. The Admin's import page draws the same part.
- A person always sees the imports they ran themselves. Other people's still need permission to read import records.
- The history counts and names only rows the person can read, and says when an import wrote others.
- An undo is refused whole when it touches a row the person can't read or may not change back, column by column, before anything is written. A share to change a row counts, as it does everywhere else.
- An undo works only on an import the person may see, and names only rows they can read.
- An undo that could put nothing back no longer marks the import as undone.
- Agents list a Table's imports by the same rules.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `import-history-and-undo`: history and undo on any app's page, by the person's own rights row by row.

## Impact

- `@featherbase/ui-kit`: `TableImport` shows past imports; the history and undo parts are shared with the Admin.
- Server: `:import-runs` and `:import-run`, and the permission rules inside `:import-revert`. No migration.
- The Admin's Past imports page, deleting the tables an import created, and deleting rows permanently stay the Admin's.
