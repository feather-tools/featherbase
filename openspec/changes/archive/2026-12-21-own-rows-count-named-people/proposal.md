## Why

A task list is shared by the person who writes a task and the person it is given to. Today an app that ships no server code has two choices for a role: every row, or only the rows the person made. With the first, everyone reads everyone's tasks. With the second, the person a task is given to never sees it. So a to-do app made from a definition file alone cannot be built.

## What Changes

- A grant limited to a person's own rows may name columns of that table that link to a person. A row naming the person there then counts as their own, beside the rows they created. In an app's definition: `"scope_mode": "creator", "person_columns": ["assigned_to"]`.
- It holds wherever own rows already hold: lists, counts, totals, search, exports, reports, linked rows, one row, its history, comments and files, live updates, agents, View as and Act as, bulk edit and delete.
- Each operation keeps its own grant, so an app can let the person named read and change a row but not delete it.
- Access follows the stored row: handing a task to someone else moves the access at once, and nobody can name themselves on a row they could not already change.
- An app naming a column that is not a link to a person on that table is refused, with the column's name.
- "What can I see?" and the app's permission list say which columns count.

Grants that name no such column behave as before.

## Capabilities

### New Capabilities

### Modified Capabilities

- `permissions-and-roles`: a grant limited to own rows can also count the rows that name the person.
- `access-explanation`: the page says which columns count.

## Impact

- Server: `own-rows.ts` (new, the one definition), `permissions.ts` and its callers, `query.ts`, `row-readers.ts`, `realtime.ts`, `apps.ts`, the Permission controller.
- Data: Permission gets a second list of columns (migration `0225`), stored in the existing Permission Column table. No row changes.
- Web: two wordings on the access page and one in the app's permission list. The Permission form shows the new list by itself.
- Not here: a rule for every Table, places, or rows reached through another row (draft PR 1464).
