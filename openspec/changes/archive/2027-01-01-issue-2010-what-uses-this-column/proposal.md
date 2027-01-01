## Why

Someone about to rename, change or remove a column can't see what depends on it. They find out afterwards, when a saved view shows nothing or a rule stops (#2010).

## What Changes

- A column's pane in Table Settings lists what uses the column: views, lists, reports, rules, permissions, apps, pages and imports, each a link to open, and how many rows hold a value.
- The list says which of them follow a rename and which keep the old name.
- Removing a column asks with the same list.
- It shows a person only what they may open, and says when there is more.
- An agent can ask for the same list before it renames, changes or removes a column, and nothing is changed by asking.

Nothing new is refused: the list shows, and the person decides.

## Capabilities

### New Capabilities

### Modified Capabilities

- `tables-and-fields`: what uses a column is shown before it is renamed, changed or removed.
- `agent-access`: an agent can look before it changes a column.

## Impact

- `apps/server`: one new function (`column-uses.ts`), one read-only address, and `dry_run` on three `/mcp` tools.
- `apps/web`: one new part in the column's pane and in Remove Column's question.
- No database change.
