## Why

ADR 0030 says most packages have no screen code: the platform's own screens draw them. BIsquared's Todo is being rebuilt to use the platform's list view instead of its own screen, and the list gets in its way. The sidebar mixes places with tools. The title carries a repeated breadcrumb. Unlabelled icons crowd the filter row. Table design sits in More beside list actions. A yes/no can only be changed by opening the row. Issue #1623 holds the agreed design, its checklist and the mockups at `docs/design/mockups/list-view/`.

## What Changes

- The Admin sidebar lists places to go. Its tools move to one Settings page in four groups, opened from Settings at the sidebar's foot, which carries the Waiting For Access count.
- A list has no breadcrumb, and its create button reads "New".
- One Views menu holds the layout, the row height, the columns, Tree Of All (only on a Table with links), the other views, Save View and the Table's default.
- Show Retired becomes Status: Active, Retired, All.
- Quick Filter (formerly Click To Narrow) is a labelled button. Its panel starts closed and opens or stays closed as each person last left it on that Table.
- Table design moves from More to a Table Settings page, reached from More by its managers.
- Every yes/no column is a round tick, changed in place with one save that carries the row's version. The square box only picks rows. This builds on #1621 (Abdullah's tick-in-list) and drops its per-column `tick_in_list` setting.
- "1–5 of 5" and Prev and Next show only when there is more than one page.
- Rules From Other Packages on Table Settings is not part of this change: it follows in its own change once the walls stream (#1632) lands.

## Capabilities

### New Capabilities

- `admin-settings`: the Admin sidebar holds places to go, and one Settings page holds the tools. Not `app-navigation`, whose scenarios are tested in a client's repository.

### Modified Capabilities

- `list-view`: the title, Views, Status, Quick Filter on demand, Table Settings, a tick on every yes/no column, page controls.
- `tables-and-fields`: the `tick_in_list` setting is removed.
- `external-data-sources`: data sources are found on Settings.

## Impact

- Admin: `ListView`, `ListRows`, `AdminLayout`, a new Settings page and a new Table Settings page.
- Server: no new endpoint. The list's `writable` answer from #1621 stays, and migration 0191 and the `tick_in_list` setting go.
- The unarchived change `issue-1289-click-to-narrow` no longer remembers the panel hidden or shown.
