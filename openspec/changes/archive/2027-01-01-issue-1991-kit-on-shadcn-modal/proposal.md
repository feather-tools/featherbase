## Why

A window that asks a question ("Leave without saving?", "Delete 2 rows?") says it must be answered first, yet the keyboard walks straight past it: the second press of Tab lands on the page behind, Escape works only while the focus happens to be inside, and a screen reader is not read the sentence (#1991). The platform's shared parts have no component library under them, so every window is made by hand and each gets this wrong in its own way. The owner decided (1-Jan-2027) to rebuild the insides of the shared parts on shadcn/ui; this is the first slice.

## What Changes

- A question keeps the keyboard until it is answered. Tab and Shift+Tab stay inside it, Escape or a click outside means the safe answer from anywhere, the focus starts on the safe answer and goes back to where it was, and a screen reader hears the question and its sentence.
- It is drawn over everything on the page: pinned headings, an app's frames, the bar and the sidebar.
- In this slice: "Leave without saving?", "Refresh and lose your changes?" and "Delete N rows?". They look as they did.
- **Unchanged for now**: the other windows (retire, viewing only, the Admin's own). Each still needs the same; #1991 lists them.
- The shared parts gain shadcn/ui's set-up (Base UI), kept private: apps use the same names as before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `usable-on-any-device`: a question that must be answered keeps the keyboard until it is.

## Impact

- `@featherbase/ui-kit` gains two packages (`@base-ui/react`, `cn`), a private folder of shadcn/ui's files, and one new public part, `ConfirmDialog`.
- The run-time module an app's page loads grows; the PR states by how much.
- A question window is announced as an alert dialog, not a dialog; tests that looked for a dialog by role look for an alert dialog.
