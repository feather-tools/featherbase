## Why

The list a package's page places (#1713) had Search and the field boxes, but no way to see or take off a filter it had no box for, no Add filter, and no Status. A remembered "Quantity > 3" narrowed it with only a line saying so. Issue #1665, part of #1653; this is the second of its pieces.

## What Changes

- The Admin's filter chips, their words, Clear All Filters and the Add filter row move into the UI kit; the Admin draws them from there, with its own Linked to… and link picker.
- A package's list shows every filter it has no box for as a chip, with Clear All Filters, and offers Add filter. The line "N more filters narrow this list" goes.
- A link column's field box, and Add filter's value for a link column, pick a row with the platform's picker (#1670).
- A package's list offers Status (Active, Retired, All) where the Table's rows can be retired, remembered for the person as in the Admin, and marks a retired row.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `list-view`: a package's list shows and adds filters, and offers Status, as the Admin's does.

## Impact

- UI kit: `FilterChips`, `FilterWords`, `AddFilterRow`; `TableList` gains them, Status and the link picker boxes.
- Admin: `ListFilters.tsx` wraps the kit's parts; no change a person sees.
