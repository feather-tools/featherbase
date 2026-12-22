## Why

#1650 gave every record in the Admin a star. A package draws its own pages, so a ticket could be starred only in the Admin, which most people who raise tickets can't use. Issue #1683.

## What Changes

- The UI kit has one star a package puts beside its own records, with nothing to declare. Tickets shows it on each ticket's row and page.
- A star changed there shows at once in the sidebar of the same page.
- Everyone but a System Manager opens a starred record on its app's own page, where the app has one. A record with no such page opens in the Admin, and shows as plain text for someone who can't use the Admin.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `starred-records`: stars on a package's own page, and where a starred record opens for someone without the Admin.

## Impact

- UI kit: one new component, `RecordStar`, that reads and changes stars through the platform calls of #1653.
- Admin and the shared bar: they read stars again when a kit component changes one, and pick where a starred record opens.
- Tickets: a star on the row and on the ticket, version 0.2.27.
