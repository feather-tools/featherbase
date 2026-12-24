## Why

The platform has no single list that groups its rows, shows them as a board and opens a record beside them. Two apps each have a carefully made one of their own, and the Admin has three simpler views that don't work together. An improvement made in one reaches none of the others (#1819).

## What Changes

This is the first step: the list itself, in the UI kit, taken from the better of the two apps' lists.

- One list, `RecordList`, with three layouts: Table, Board and Cards. Each can be grouped by a choice, a link or a yes/no, with a count on each group.
- The record opens beside the list: one click beside, two clicks on the whole page, arrow keys to step, Escape to go back. When the open one leaves the list, the next one opens. The person drags the line between the two, and the width is kept.
- In the list: sorting inside the groups, search as you type, picking a range, changing a choice or a person in the row, and Undo.
- A card dropped on another column is an ordinary save, so it follows the same permissions. An app may ask something first, or do the change itself.
- A Table with nothing declared gets a plain list, and a plain right side: the record's number, its title, its fields one under the other, then its comments.
- An app may bring its own rows, columns, cards, groups, icons, header controls, empty words, phone form and right side.
- How a list opens is settled in one order: what this person last chose there, then the site's default for that page, then what the app says, then the plain start.
- A Table's default view may now be kept for one page of an app too, with the group, whether the record opens beside, and the widths.

Not in this step: the server counting groups and sending their first rows, filters, saved views, choosing columns, paging, changing many rows of a plain list at once, the screen where a System Manager sets a page's default, and the Admin showing its Tables with this list. `design.md` says where each fits.

## Capabilities

### New Capabilities

- `shared-list`: one list with a record beside it, for every Table and every app.

### Modified Capabilities

- `list-view`: a default view may be for one page of an app.

## Impact

- `@featherbase/ui-kit`: `RecordList` and its parts. `TableList` and `Board` stay until the Admin and the apps have moved over.
- Server: a Table's default view may name the page it is for. One migration, which adds a column.
- No app's screens change until the app adopts the list.
