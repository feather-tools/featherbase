## Why

A person who saved a view of a Table in the Admin can't open it where an app shows them the same Table, and can't save one there. Issue #1665, part of #1653; this is the fourth of its pieces.

## What Changes

- The saved views above a list, the form that saves one, sharing, deleting and starring a view, and Reset to the Table's Default move into the UI kit; the Admin draws them from there.
- A package's list shows the Table's saved views, opens them, and saves its own filters as one, under the same rules: private until shared, changed only by its owner.
- A package's list offers Reset to the Table's Default under Views when the person's list differs from it.
- A refusal to share or delete a view is shown in the platform's words; it was silent.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `saved-views`: a package's list has the Table's saved views, as the Admin's does.

## Impact

- UI kit: `SavedViewsBar` and the two Views items; `TableList` gains them.
- Admin: draws them from the kit; the sidebar hears a changed view from any part of the page.
- Server: none.
