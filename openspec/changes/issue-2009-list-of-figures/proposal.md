## Why

An app that shows figures, such as targets and actuals for each subcategory, cannot use the shared list: it has no totals, no heading over several columns, and no way to keep a row's name in sight beside many columns. Such apps draw tables of their own instead (#2009).

## What Changes

- A column can have a total. Each group then shows it beside its name, and a list can end in a row with the totals of everything shown.
- Columns next to each other can share a heading, such as Quantity over Target and Actual.
- Where the columns need more room than there is, the table scrolls sideways and the first column stays. This is layout, so it is a point of the issue's checklist and a check of the story in a real browser, not a requirement here.
- A list can be seen as a grid, such as stores by category, with one figure in each box. It says it is too long where it has more rows than it draws one by one.
- A Period choice offers the days a month has: yesterday, the month to date, the whole month, or day by day.
- A list can draw its rows closer together, and a filter bar can take one low line.
- An app's page can show the comments of a record that the first comment makes.
- A list that asks for none of these looks and works as before.

## Capabilities

### New Capabilities

### Modified Capabilities

- `shared-list`: totals for groups and for the list, and headings over several columns.
- `comments-and-history`: a record made by its first comment.

## Impact

- The UI kit's shared list (`record-list/`), its story, and the look kit's gallery. No server change, and nothing new is saved.
- `grid` is one more layout a person's choice can hold. A site on an older platform does not know it.
