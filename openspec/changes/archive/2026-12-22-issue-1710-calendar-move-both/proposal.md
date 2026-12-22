## Why

Moving an event on the calendar changes only its start, so its end can be left behind: "Paint the shed" (21st–23rd) moved to the 24th ends on the 23rd, before it starts (#1710, found by the verifier of #1663). Siraj's answer, 22-Dec-2026: "Yes, move both".

## What Changes

- Moving an event moves its start and its end by the same number of days, so its length stays the same. An event with no end moves only its start.
- Where the start or end holds a time, the time of day stays as it was.
- Both dates save together in one change, with the person's own rights. If the person may not change the end, or the server refuses, neither moves and the server's words show.
- The end is the column the page names (`endColumn`), or, with none named, another readable Date column whose name says it is the end (a whole word end, ends or finish: end_date, ends_on, finish_date). Any other date stays: a bill's warranty_until doesn't move with its bill_date, and the calendar never shows it. The same part draws the calendar in the Admin and on a package's page.
- Stretching a bar on the timeline still changes only its end.

## Capabilities

### Modified Capabilities

- `board-calendar-and-timeline-views`: a calendar move keeps an event's length.

## Impact

`packages/ui-kit/src/Calendar.tsx` (an `endColumn`, and the move). No server, route or data change.
