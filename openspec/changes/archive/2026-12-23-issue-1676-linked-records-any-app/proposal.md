## Why

The Admin can show what is linked to a record: the records it points to, and every record that points to it, by name and counted. An app's own page can't, so an app builds its own or goes without (#1676, part of #1653). And for someone who may read a linked record but not the link itself, the Admin's panel fails as a whole instead of showing the rest.

## What Changes

- Any app can place the panel of linked records on its page. It names the Table and the record, and declares nothing else.
- The Admin shows the same panel where it has it now, on a person's page. Its other places that list linked records draw each one the same way.
- Each person sees, and is told the number of, only the records they may read.
- On an app's page, the rest of a long group opens in place, so nobody leaves the app to read it.
- A link the reader may not see is left out, and the rest still show.
- Not in this change: the checklist view on an app's page. It waits until an app asks for it, and #1676 stays open for it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `record-workspace`: a record's linked records show on any app's page, for each reader.

## Impact

- UI kit: a new `LinkedRecords`, in the one public list, and the rules for naming a linked record, moved from the Admin.
- Admin: the panel on a person's page becomes a thin wrapper.
- Server: the read of a record's links. No migration, no new route.
