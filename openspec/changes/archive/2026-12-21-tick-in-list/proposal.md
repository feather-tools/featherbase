## Why

In an app made only from a definition file, such as a to-do list, finishing a task takes opening its row or a bulk edit. People expect to tick a task off where they see it, in the list.

## What Changes

- An app's maker can mark a yes/no column so that every row of the list shows it as a round tick. One click completes the row, another reopens it, and each click saves at once.
- The tick never opens or selects the row, and looks different from the square selection box. Selecting and changing many rows at once stay as they are.
- Someone who may not change that row or column sees the tick greyed.
- A refused tick goes back, and the list says why. The tick saves against the version of the row on screen, so a colleague's earlier change is never overwritten.
- Marking is off by default, is refused on any other kind of column, and an installed app can turn it on without touching a row.

## Capabilities

### New Capabilities

### Modified Capabilities

- `list-view`: a marked yes/no column is ticked in the list.
- `tables-and-fields`: marking a yes/no column to be ticked in the list.

## Impact

- Server: one column setting (`tick_in_list`) with a migration; the list's answer says, when asked, which cells the person may change.
- Shared UI: a round tick component (`RoundTick`) with its story.
- Admin: the list, its phone cards and its card layout; the Table builder and column editor offer the setting.
- Not included: other column types, the board, calendar and timeline, nested rows, and a marked column that is the row's title.
