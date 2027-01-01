## Why

The windows people fill in or act from, such as Retire with its reason or Merge Into… with its comparison, say they must be dealt with first, yet Tab walks out of them to the page behind, Escape works only while the focus is inside, and closing one can lose the focus altogether (#2017). The last change (#1991) put the platform's questions on shadcn/ui and fixed this for them; the other windows are still each made by hand.

## What Changes

- While a window is open it holds the keyboard: Tab and Shift+Tab stay inside it, Escape from anywhere or a click outside leaves it, and the focus goes back to what opened it.
- Escape closes the window alone: a record open beside a list stays open.
- While a window's action is being carried out, Escape and a click outside do nothing, and a refusal is said in the window, which stays open.
- Text selected from inside a window to outside it no longer closes the window.
- A menu's item that closes the menu leaves the focus on the menu's button.
- In this slice: Retire, "viewing only", Delete a record, Delete a Table, Disable an app, Exit Act as, Make This the Table's Default, Merge Into…. They look as they did, but for Make This the Default, Exit Act as and viewing only, which are now white and raised like the rest.
- **Unchanged for now**: the form windows (Archive, Rename, Change Password, Delete With History, Save as View, Remove Column, sign-in methods, access tokens), the View as picker, and a record pane that is merely open. #2017 lists them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `usable-on-any-device`: a window holds the keyboard while it is open.

## Impact

- `@featherbase/ui-kit` gains one public part, `Dialog`, and `ConfirmDialog` can show a refusal, offer other ways out and wait for its answer. No new package.
- The check that counts hand-made controls names both parts as the way to make a window, and the counts of six Admin files go down.
- Delete a record, Delete a Table and Disable an app are announced as alert dialogs; tests that looked for a dialog by role look for an alert dialog. Disable an app starts on Cancel, where it started on Disable.
- The run-time module an app's page loads changes size; the PR states by how much.
