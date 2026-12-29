## Why

Cmd+Enter sends a comment, and does nothing in almost every other text box (#1894). A person who learns it in one place expects it everywhere.

## What Changes

- Cmd+Enter, or Ctrl+Enter, in any text box presses the button that saves or sends it: in the Admin, in every app, and on pages made in Featherbase. No app or screen sets anything up.
- The button is found from the page itself: the nearest primary button after the box, or the form's own submit button. Where it isn't clear which, nothing is pressed. A long text with no button is left, which saves one that saves when left, such as a task's description in Projects. A screen can name its button with `data-finish-button`.
- The comments panel uses the same listener, in place of its own.
- The keys are on the Keyboard Shortcuts list.

## Capabilities

### New Capabilities

### Modified Capabilities

- `keyboard-shortcuts`: save or send from any text box.

## Impact

- The UI kit's `finish-key.ts`, put on by the Admin's entry, the bar every app page loads, and the frame of a page made in Featherbase. An app gets it with the platform, without a new build.
- The kit's primary and danger buttons carry a class that draws nothing, `is-primary` and `is-danger`.
- Not in this change: the hint beside each button, as the comments panel has.
