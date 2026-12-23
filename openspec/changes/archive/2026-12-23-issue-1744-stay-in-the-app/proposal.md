## Why

Someone reading a ticket clicks a colleague's name, and the Admin opens. Tickets and its sidebar are gone and they have lost their place. Someone who can't use the Admin gets no link at all, even where they may read that colleague's record. The owner calls this "the main wall" (ADR 0033, issue #1744).

## What Changes

- In any app, a record the app has no page of its own for opens inside that app, with what the person was looking at still there. They can follow its links, go back one record at a time, give the record the whole page, and close it.
- Only the person's permissions decide whether it opens. Someone who can't use the Admin but may read the record gets a link too.
- The open record has an address: a reload keeps it open, and a copied link opens it for a colleague in the same app.
- The platform's own links on an app's page (search results, Recently Opened, Starred) keep the person in the app too.
- An app declares nothing. The Admin itself does not change.

Agreed by the owner (23-Dec-2026): the record opens beside the page, with Full Page, and permissions alone decide.

Built as suggested, **not confirmed by the owner**:

- A way from the open record to the Admin, only for people who can use the Admin.
- Editing the open record in place, only for someone who may change it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-navigation`: where a record opens from an app's page, and from the platform's own links there.
- `starred-records`: a starred record opened from an app's page.

## Impact

- The UI kit's record links and pickers, and the platform's bar on every app's page.
- Tickets: its ticket list narrows when a record is open beside it, and its address names the ticket being read.
- No change to what the server lets anyone read.
