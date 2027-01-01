## Why

A Table cannot show a value from the row it links to (the client's city on a project), nor how many rows of another Table link to one of its rows (the tasks of a project). Builders copy the value by hand, where it goes stale, or write an app page just to show it. Airtable, Odoo and Salesforce each have both; the study of the three (#2001) ranked it fourth of the ideas to take.

## What Changes

- A new kind of column, a **Lookup**, shows a value from the linked row: the builder names a link column of the Table and a column of the Table it points at.
- A new kind of column, a **Count**, shows how many rows of another Table link to the row, optionally only those matching a filter.
- Both are worked out each time a row is read. Nothing is stored, so neither is ever stale, and neither can be typed into.
- Neither shows a person more than they may read on the other Table: a Lookup is empty for them, and a Count counts only the rows they may read.
- A list can be sorted and filtered by either.
- A Lookup or Count that names something that is not there is refused, when the Table is saved and when an app's files are checked.
- An agent that asks what a Table holds is told of both, as read-only.
- **Unchanged**: a link column, and every stored kind of column.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tables-and-fields`: a column can show a linked row's value, or count the rows that link here.

## Impact

- A migration adds five properties to a column's definition. No Table's rows change.
- The list and row reads, the Table definition checks, `featherbase validate` and the agent's `describe_table`.
- The generic list and form draw both kinds; one case each in the two column-control switches that #1988 is turning into a registry.
