## Why

An event on the calendar could be picked up only from the thin edge around its name, because pressing the name only opened the record. A long name leaves almost no edge (#1710). A board's cards were the same.

## What Changes

- Pressing the name and dragging moves the event or the card. A click on the name still opens the record, and so does the keyboard.

## Capabilities

### Modified Capabilities

- `board-calendar-and-timeline-views`: a card and an event are picked up anywhere on them.

## Impact

`packages/ui-kit/src/Calendar.tsx`, `Board.tsx`, `table-views.ts`, so the Admin and every app's page.
