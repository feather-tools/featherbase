## Why

Checking #1954 found that the Admin's address of a retired ticket, or of a number that doesn't exist, opened another ticket in Tickets, with its comment box ready. Someone who can't use the Admin was also left on "Your apps" when they followed the same link twice.

## What Changes

- Before an Admin address goes on, the record is read as the person: a missing or retired one stays in the Admin, which says so.
- Tickets opens the ticket its address names or says it isn't here. It never opens another in its place.
- Someone who can't use the Admin always goes on to the app.
- When the server doesn't answer in 3 seconds, the Admin shows, never an empty page.

## Capabilities

### New Capabilities

### Modified Capabilities

- `app-navigation`: what stays in the Admin.
- `tickets-workspace`: a ticket that isn't there.

## Impact

- `apps/web/src/lib/own-page.ts`, `apps/web/src/lib/admin-links.ts`; `example-apps/tickets/src/main.tsx`.
