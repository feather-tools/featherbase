## Why

A package's page could show a Table's rows only by building its own simple list. The Admin's list, with its columns, sort, filter boxes and pages, was the Admin's alone. Issue #1665, part of #1653; this is the first of its three pieces (the list with sort, filters and pages; then saved views; then bulk actions).

## What Changes

- The UI kit has the list of a Table, the same as the Admin's: the columns the Table's list arrangement and the person's own give it, its sort, its Search and field boxes, and its pages. A package's page places it with the Table's name and declares nothing else.
- Its filters, sort and page live in the package page's own address under the list's own names, leaving the page's path and other parameters alone.
- The person's sort and filters are remembered for them on the Table, in the same place as the Admin's list keeps them.
- The Admin's list draws the same parts from the kit (the column and order rules, Search and the field boxes, the headings, the pager), and looks and works as before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `list-view`: a package's page places a Table's list, the same as the Admin's.

## Impact

- UI kit: `TableList`, and the parts the Admin's list now draws from it.
- Admin: its list modules re-export the kit's; no change a person sees.
- `test-apps/pantry`: a made-up app with one Table, for the scenario.
