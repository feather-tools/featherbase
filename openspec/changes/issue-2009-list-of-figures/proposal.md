## Why

An app that shows figures, such as targets and actuals for each subcategory, cannot use the shared list: it has no totals, no heading over several columns, and no way to keep a row's name in sight beside many columns. Such apps draw tables of their own instead (#2009).

## What Changes

- A column can have a total. Each group then shows it beside its name, and a list can end in a row with the totals of everything shown.
- Columns next to each other can share a heading, such as Quantity over Target and Actual.
- Where the columns need more room than there is, the table scrolls sideways and the first column stays. This is layout, so it is a point of the issue's checklist and a check of the story in a real browser, not a requirement here.
- A list that asks for none of these looks and works as before.

## Capabilities

### New Capabilities

### Modified Capabilities

- `shared-list`: totals for groups and for the list, and headings over several columns.

## Impact

- The UI kit's shared list (`record-list/`), its story, and the look kit's gallery. No server change, and nothing new is saved.
- Not in this change: the Grid layout and the Period choice, which are parts 2 and 3 of the issue.
