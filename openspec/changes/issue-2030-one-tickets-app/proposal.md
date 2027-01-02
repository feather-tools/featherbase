## Why

Tickets exists three times: an old version here, and a redesigned copy in each of two clients' own repositories. Every fix is made by hand in more than one place, and a client waits for work another already has (#2030).

The owner decided on 2-Jan-2027: one Tickets app, kept in Featherbase, and where clients differ it is by settings.

## What Changes

- The redesigned Tickets takes the place of the old pages: one list as a table, a board or cards, with the open ticket beside it or on the whole page. A ticket can be urgent or on hold.
- The shared list can show only part of itself, such as the tickets that are New. Every app's lists get it.
- A site running any of the three copies upgrades to it and keeps its tickets, comments, files, stars and settings.
- For that, an app can say that one of its versions was also reached by other upgrade steps. A site that took exactly those steps upgrades; any other difference is still refused.

## Capabilities

### New Capabilities

### Modified Capabilities

- `tickets-workspace`: one page for the lists and the open ticket; who is set up to handle tickets is said instead of which connections are.
- `tickets-assignment-email`: a ticket can be given to somebody from the list and the board too, and each asks first.
- `tickets-data-quality-rules`: the warning about rows left to fix is said on the step that finishes the ticket.
- `shared-list`: a filter by whatever the list can be grouped by.
- `tickets-sub-tickets`: how a parent counts its sub-tickets.
- `trusted-runtime-packages`: an app joined from copies upgrades the sites that ran them.

## Impact

- Every Tickets screen in this repository changes. The app's Tables gain one Column, whether a ticket is urgent.
- A new, optional entry in an app's manifest, `otherHistories`. Apps without it behave as before.
- The two clients' repositories drop their copies later, each after a rehearsal on a restored copy of its data.
