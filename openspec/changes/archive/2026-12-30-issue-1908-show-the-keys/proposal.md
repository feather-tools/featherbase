## Why

Cmd+Enter works in every text box, but only the comments panel says so. Nobody can know it elsewhere, nor which button it will press (#1908).

## What Changes

- While somebody writes in a box, the keys stand beside the button they would press, in that button's own words: "⌘ Enter to raise ticket". It is the same in the Admin, in every app and on pages made in Featherbase, with nothing to set up.
- They are drawn only in empty room: nothing moves and nothing is covered. Without room, the button's own tooltip says it.
- The bar with a record's unsaved changes says it always.

## Capabilities

### New Capabilities

### Modified Capabilities

- `keyboard-shortcuts`: the keys are shown where they work.

## Impact

- The UI kit's `finish-hint.ts`, put on where the keys are. It finds the button as the press does, so the two cannot differ.
- Not in this change: a box that saves when it is left, such as a task's description in Projects. It has no button to stand beside, and nothing on the page says that it saves this way.
