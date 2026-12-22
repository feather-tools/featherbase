## Why

Sometimes one person needs one record that their role doesn't reach: a colleague's opinion on an agreement, or help with a private ticket. Today only a System Manager can give that, through a general Table with no screen made for it. Issue #1661 holds what the owner settled from the mockups on 22-Dec-2026, and the mockups are at `docs/design/mockups/share-a-record/`.

## What Changes

- Anyone who can open a record can share it with one person, to view or to edit, from a Share button on the record's page. It is the same button in the Admin and on a package's page.
- Nobody gives more than they have, and a person a record was shared with can't share it on.
- A share can have an end date, and it can be taken back. Either way the record closes to that person at once: its files, comments, history and star too.
- The record's history says who shared it with whom, and the person is notified.
- A private ticket can be shared by the person who raised it, the person it is assigned to and support. Support's own notes stay hidden.
- **BREAKING**: the unused "share" tick on a share, which said a person could pass a record on, is removed.

## Capabilities

### New Capabilities

- `record-sharing`: sharing one record with one person, what they may do with it, when it ends, and who may share or take back.

### Modified Capabilities

- `permissions-and-roles`: the promise that a System Manager can share a row moves to `record-sharing`, where anyone who can open it may.
- `files-and-sharing`: a file reached only through a share closes when the share does. Until now a link already handed out kept working for a few minutes.
- `transactional-runtime-actions`: an app's own named readers and the shares people give are kept apart.
- `tickets-type-transitions`: sharing a private ticket.

## Impact

- Server: migration 0201, one new routes file, and every place that reads shares to decide access.
- UI kit: a Share button and a "shared with you" notice, used by the Admin's record page and Tickets.
- Tickets: a new version.
