## Why

ADR 0030 says a person's roles decide what they may read or change, whichever package asks. Row 12 of its review was left open: an app's base-Table reads (`ctx.baseTables`) ran as the app, so anyone who could open a page saw every row of a declared Table, whatever their own permissions. The owner chose the person's own permission (22-Dec-2026): "The objective is to move all sorts of permission ideas, role-based access control, role-level filtering, all of that into the platform, and every app should use this."

## What Changes

- A base-Table read, in an app's reads and actions and in a validator, runs as the person: it returns only the rows and columns they may read, and a Table they may not read reads as nothing. `available()` says no for such a Table.
- `changedBy` lists only rows the person may read.
- A read for a person needs no `linked_tables` line: their permissions decide what comes back. Jobs and proposals still need the Table linked. The app's declaration still limits the columns.
- Jobs keep reading as the app: a job has no person.
- Tickets shows a ticket's covered rows only to someone who may read Data Quality Row, and tells support that both a linked Table and a read grant are needed.

Client apps that read base Tables must ship grants for the people who use them; the Dash list is in the walls stream's notes.

## Capabilities

### Modified Capabilities

- `transactional-runtime-actions`: base-Table reads run as the person.
- `trusted-runtime-packages`: a taken-over Table reads the same for someone who may read it.
- `tickets-data-quality-rules`: covered rows show to readers of Data Quality Row.

## Impact

- `apps/server/src/change-proposals.ts` (`baseTablesReader`), `runtime-actions.ts`, `runtime-packages.ts` (validators).
- `example-apps/tickets/src/server.ts` (the setup line).
