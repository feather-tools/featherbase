## Why

An app's own page can show a Table's list, narrow it and open its saved views, but a person who has to change or delete
several rows still has to open the Admin's list (#1665, part 5 of 5).

## What Changes

- A package's list has the boxes that pick rows, and the bar that changes a field of, or deletes, every row picked. They
  are the Admin's own, moved into the UI kit; the Admin draws them from there.
- A refusal names the refused row as the list does, as a link to it, rather than by its id in plain text. The server's
  answer says which row it is about.
- Deleting several rows works on a Table that belongs to an app: it was always refused, because the change didn't say
  which version of each row it read.
- Nothing changes in who may change what: the server puts each row through a single row's save or delete, checked
  against the person's own permission, whichever page asks.

Not in this change: Delete With History… stays in the Admin.

## Capabilities

### Modified Capabilities

- `list-view`: acting on many rows at once works on a package's page, and each row is checked against the person's own
  permission.

## Impact

- `packages/ui-kit` (`BulkBar`, `TableList`), `apps/web` (`ListView`), `apps/server` (the refusal's `row`).
