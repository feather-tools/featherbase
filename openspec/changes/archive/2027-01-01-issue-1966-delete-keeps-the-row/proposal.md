## Why

People meet four words for one wish: Delete, Retire, Archive and Delete With History (#1966). Delete, the one they reach for first, is refused for any row that was ever changed, commented on, shared or linked, with advice to retire it instead. The owner, 01-Jan-2027: "We can just say everything is deleted, and then inside, we just archive. … Every button should be just called 'Delete'."

## What Changes

- **Delete keeps the row.** On a person's own Tables and an app's Tables it leaves every list, keeps all it has gathered, and comes back. It is never refused for history, comments, files, shares or rows that link to it, and it asks nothing first.
- **Undo right after, Restore later.** Whoever deleted a row brings it back, and so does whoever may edit it.
- **No reason is asked.** One may still be given by a tool that has it.
- **Words.** Screens say Delete, Deleted and Restore. Retire and Reactivate stay for the platform's own records (a person, a service account), which end as before.
- **BREAKING**: the API's `DELETE` of such a row no longer removes it, and is no longer refused for what the row has. A row just added is still removed outright with `as_if_never=1`, under the old rules; that is what an Undo of adding it, and an undo of an import, use.

Not in this change: the Recycle Bin, asking for a permanent deletion, and the 30 days (the second part of #1966); Tables themselves (Archive and Delete of a Table).

## Capabilities

### New Capabilities

### Modified Capabilities

- `row-deletion`: Delete keeps the row and brings it back; the old refusals hold only for a row removed outright.
- `row-retirement`: no reason is required, whoever deleted a row restores it, and a person's own Tables say Deleted and Restore.

## Impact

- `DELETE /api/table/:table/:row`, `:bulk-delete`, an agent's `delete_row`, and an app's `documents.delete`.
- The Admin's form and lists, the shared list's bar for picked rows, and the kit's part for an app's page.
- Act as Undo, the undo of an import, and uninstalling an app, which each met a deleted row as one that was gone.
- ADR 0019 and `CONTEXT.md`.
