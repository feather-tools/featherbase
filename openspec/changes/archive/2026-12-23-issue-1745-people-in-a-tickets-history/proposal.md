## Why

A ticket's history names people as plain text, even for someone who may open their records. Everywhere else in Featherbase a person's name leads to their record (#1745).

## What Changes

- In a ticket's history, whoever wrote a note or made a change, and whoever a change assigned the ticket to, lead to their record for someone who may open it. For anyone else the names stay plain text.
- Who may read people does not change.
- Two repairs that change no promise: names on a ticket become links again after one failed answer from the server, and a test keeps a sub-ticket's own id in the address, as it has been since #1744.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `tickets-workspace`: the people in a ticket's history lead to their records.

## Impact

- Tickets: a new version, with no change to its data.
