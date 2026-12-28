## Why

A person can tag a record, but can't find records by a tag. A tag shows only on the record itself, so tags are no use for finding work (#1867).

## What Changes

- A list shows each row's tags beside its name.
- Quick Filter has a list of them, **Tags**, which works as its other lists do: each with how many rows carry it, and several ticked mean any of them. Clicking a tag on a row makes it the only one picked.
- The same in the Admin and on any app's page that places the platform's list, which may leave it out as the piece `tags`.
- Only rows the person may read count, for the rows and for the tags offered.

## Capabilities

### New Capabilities

### Modified Capabilities

- `assignments-tags-and-rules`: find rows by their tags.

## Impact

- One more filter in the list language (`['row_id', 'tagged', ['urgent']]`), so an address, a saved view, the totals and Quick Filter's counts work with it. No new table or migration.
- The list read takes `with_tags`; `:narrow` counts the rows' tags.
- Adding or removing a tag now tells the Table's lists, without naming the row, not only the pages watching that row.
- Not in this change: tags in the search across Tables, only the rows that carry both of two tags, a colour a person picks, renaming a tag everywhere.
