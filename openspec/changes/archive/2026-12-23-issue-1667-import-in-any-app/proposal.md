## Why

Importing a spreadsheet works only in the Admin. A person who works in an app has to leave it to bring rows in, and someone who can't use the Admin can't import at all (#1667). Import also decides who may do what a row at a time as it writes, so a refusal part-way leaves the rows before it behind, and its check says more about hidden rows than a list does.

## What Changes

- The UI kit gets `TableImport`. An app places it with the name of one of its Tables. The person picks a file, matches its columns, sees what would change, and runs it, without leaving the app.
- The import's own parts (reading the file, matching columns, the preview, the check, the two confirmations) move into the kit, and the Admin's wizard uses the same ones. Making a new Table from a file, and importing many sheets in one run, stay in the Admin.
- The server says what a person may import into a Table: whether they may add rows, change rows, and which columns they may give.
- A refused import writes nothing, also when the refusal is about a row in the middle.
- A check and an import match only the rows the person can read, and only on a column they can read. A check never compares a value they can't read; it says so instead.
- A check reports each row the person may not add or change, with why.

History and undo on an app's page follow in a second change for the same issue.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `spreadsheet-import`: import from any app's page, and a check that follows the person's own rights.

## Impact

- `@featherbase/ui-kit`: `TableImport` and the parts it shares with the Admin's wizard; it reads spreadsheet files with SheetJS, loaded only when a file is picked.
- Server: `:import-options`, and the permission rules inside `:import`. No migration.
- Admin: the wizard draws the kit's parts and looks as before.
