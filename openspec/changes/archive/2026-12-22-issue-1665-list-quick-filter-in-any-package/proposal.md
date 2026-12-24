## Why

The list a package's page places (#1713, #1726) can be searched, filtered and paged, but not explored: no Quick Filter with its counts, no Linked to…, no Choose Columns, no Compact Rows and no total. Issue #1665, part of #1653; this is the third of its pieces.

## What Changes

- Quick Filter's panel, Linked to…, Choose Columns, the action menu and a list's total move into the UI kit; the Admin draws them from there.
- A package's list offers Quick Filter, Linked to… and Not linked to…, Choose Columns, Compact Rows, its count and its total. The columns, density and Quick Filter's open state are the person's own, shared with the Admin's list of that Table.
- A filter value in the address that is no text, number, true/false or empty answers 400 with a message naming the column, not 500.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `list-view`: a package's list offers Quick Filter, Linked to…, Choose Columns, Compact Rows and its total, as the Admin's does.

## Impact

- UI kit: the moved parts and the reads they share; `TableList` gains them.
- Admin: imports them from the kit; no change a person sees.
- Server: a list read refuses a filter value that isn't plain.
