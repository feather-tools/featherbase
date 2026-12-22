## Why

Every filter counted as a step, so a list that was only filtered showed a whole row above it: Back, Forward, "Tickets › Status: Open", Copy link and Recent paths. The filter then showed twice, in that row and as its chip. Issue #1678 holds the owner's choice (B, 22-Dec-2026).

## What Changes

- A list that is only filtered shows no path row, however many filters it has.
- The row shows once the person has moved from one thing to another: a list and then a record, or Stores › North Street › its Tickets.
- Steps that only filter the same list (or the same record's pane) read as one place on the row, so filtering the last list of a path adds no step to it.
- The row no longer has Copy link: the browser's address has the link.
- The browser's Back still undoes a filter: each filter is still a step of the path, and a browser history entry.
- Recent paths stays in the row for now, so no remembered walk becomes unreachable: the sidebar's Recently Opened shows at most five items, shared with pages and records, while Recent paths offers ten walks. Removing it stays open in #1678; this change is part of it.

## Capabilities

### Modified Capabilities

- `record-workspace`: when the path row shows, and what it holds.

## Impact

`apps/web/src/lib/nav-path.ts` (where the path's places are), `apps/web/src/components/NavPathBar.tsx`, and the kit's `PathBar` (Copy link removed), with their tests, story and gallery demo. No server or data change.
