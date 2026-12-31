## Why

A System Manager who opens a ticket or a task from the search, a star, Recently Opened or a pasted link lands on its Admin form, though its app has its own page for it (#1954). Everyone else already lands on the app's page.

## What Changes

- A record opens on the own page of the app its Table belongs to, for everyone, wherever the link is.
- The Admin's address of such a record, opened from outside the Admin, goes on to the app's page. It replaces the address, so Back works.
- Where the app has no page for it, is switched off, or the person may not open it, the Admin's page shows as before.
- The Admin's form stays reachable on purpose: a row of the Admin's own list, a reload, Back and Forward stay there, and an app's page can offer Open in Featherbase to someone who can use the Admin. Tickets does.
- On an app's page nothing changes: a record still opens inside that app (#1744).

A record of the platform's own Tables, or of another app's, that an app also has a page for opens where it did: such an app shows the record, but the record isn't the app's.

## Capabilities

### New Capabilities

### Modified Capabilities

- `app-navigation`: the rule, and the Admin's address going on; where a recent record opens.
- `starred-records`, `questions-and-notes`: a System Manager opens a record where everyone else does.

## Impact

- `apps/web`: `lib/own-page.ts` (the one place the rule is written), the Admin's record route, the links in the shared sidebar, the command bar and the Admin's home.
- `packages/ui-kit`: `OpenInFeatherbase`. `packages/shared`: the words in an address that ask for the Admin.
- Tickets 0.2.39 offers Open in Featherbase.
- No database or server change.
