## Why

An app often has a field that only makes sense once another one is filled: a task can be assigned
only when it is in a project. Today each app writes that rule as code of its own, a validator that
refuses the save and clears the value. The owner asked that an app say it in its declaration
instead, with no code, and that every form show it: the field waits, greyed out, until the other
one is filled.

## What Changes

- A column can name another column of its Table that must be filled first (`needs_column`).
- Every save, from a form, a list, an import or the API, refuses a new value while the needed
  column is empty, with a message on the field: "Pick a project first".
- A save that empties the needed column clears the dependent one in the same save. A row that
  already holds a value while the needed column is empty saves with it cleared.
- Every form greys the field out while the needed column is empty, and empties it when that column
  is emptied.
- Install and `featherbase validate` refuse a column that needs a missing column, needs itself
  (or another column that in turn needs it), or is required.
- The Admin's column editor shows and sets it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tables-and-fields`: a column can need another column to be filled first.
- `core-forms`: a field that needs another waits, greyed out, until that one is filled.

## Impact

- Server: a column property stored with the column (migration), its checks in the Table engine
  and in an app's declaration, an app's `alterColumn` step, and one step in the save chain.
- Admin and app forms: the shared field control.
- Not handled: deleting the needed row does not clear the dependent column; rows in a sub-table
  are not judged.
