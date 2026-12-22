## Why

The calendar and the timeline are only in the Admin. Issue #1663 asks for the platform's board, calendar and timeline on any package's page; the board came first (#1699). This change brings the other two.

## What Changes

- The calendar and the timeline move into the UI kit as `Calendar` and `Timeline`. A package's page shows them for a Table it can read by naming the Table, and optionally the date columns and filters on the rows. It declares nothing.
- The Admin's calendar and timeline become thin wrappers around them, so the Admin and a package's page show the same part on the same data. The Admin's heading and List view link stay the Admin's.
- As on the board:
  - a move or a stretch is saved with the person's own rights, through the ordinary save, as of the row the view showed;
  - an event or bar the person may not change can't be dragged;
  - a refused change goes back and shows the server's words;
  - a row opens where the page opens records.
- `test-apps/planner`'s page also shows its Jobs on a calendar and a timeline.

## Capabilities

### Modified Capabilities

- `board-calendar-and-timeline-views`: the calendar and the timeline on any package's page, the same as in the Admin, changed only by people who may change the row.

## Impact

`packages/ui-kit/src/Calendar.tsx` and `Timeline.tsx` (new) and their exports. `apps/web/src/components/CalendarView.tsx` and `GanttView.tsx` become wrappers. `test-apps/planner`'s page, tests and scenarios. No server, route or data change.
