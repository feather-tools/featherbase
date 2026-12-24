## Why

Letting go of a timeline bar's end outside the timeline lost the change, and the bar then followed the pointer with no button held (found beside #1710).

## What Changes

- The bar's end follows the pointer outside the timeline too, and letting go anywhere saves it.

## Capabilities

### Modified Capabilities

- `board-calendar-and-timeline-views`: a resize ends wherever the pointer lets go.

## Impact

`packages/ui-kit/src/Timeline.tsx`, so the Admin and every app's page.
