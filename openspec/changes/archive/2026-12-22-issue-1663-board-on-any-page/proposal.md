## Why

The board is only in the Admin. A package that wants its own page to show a Table's rows as a board has to build one, and its board would then differ from the Admin's. Issue #1663 (part of the epic #1653) asks for the platform's own board, calendar and timeline on any package's page. This change does the board; the calendar and the timeline follow in their own change.

## What Changes

- The board moves into the UI kit as `Board`. A package's page shows it for a Table it can read by naming the Table, and optionally the choice column to group by and filters on the rows. The package declares nothing.
- The Admin's board becomes a thin wrapper around the kit's `Board`, so the Admin and a package's page show the same part on the same data. The Admin's title, group-by switch and List view link stay the Admin's.
- A move is saved with the person's own rights, through the ordinary save. A card the person may not change can't be dragged. A refused move leaves the card where it was and shows the server's words.
- A card opens its record where that page opens records (`RecordLink`, so `RecordPagesProvider` on a package's page, the Admin's record page in the Admin).
- A made-up app, `test-apps/planner`, proves it: one Table with a stage and two dates, readable by everyone and changeable by a Planner.

## Capabilities

### Modified Capabilities

- `board-calendar-and-timeline-views`: the board on any package's page, the same as in the Admin, and moves only by people who may change the row.

## Impact

`packages/ui-kit/src/Board.tsx` (new) and its export; `apps/web/src/components/KanbanView.tsx` becomes a wrapper. `test-apps/planner` (new), the board's tests and a scenario. No server, route or data change.
