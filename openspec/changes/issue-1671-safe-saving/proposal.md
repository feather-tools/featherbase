## Why

The Admin's form shows a record's saved state, says when someone else changed it, keeps a stale save from overwriting their change, and warns before leaving unsaved edits. A package's page had none of these unless it wrote them itself: Tickets wrote part, and silently drops edits when the record changes. Issue #1671; the field errors landed first (#1717).

## What Changes

- The UI kit gets `useRecordForm({ table, row })`: the record read live, the values being edited, whether they are saved, saving with the record's stamp, and each field's error from a refused save.
- When someone else changes the record:
  - with nothing unsaved, the form takes their version;
  - with unsaved edits, the edits stay and the kit's notice says so, with Refresh to take their version;
  - a save made over their change is refused, and the notice shows.
- The kit's `SaveState` shows "Not saved" or "✓ Saved", and when and by whom it last changed. The Admin's own is now a thin wrapper that gives it the person's link.
- While edits are unsaved, leaving the page or reloading it asks first.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `core-forms`: a package's form saves as safely as the Admin's.

## Impact

- `@featherbase/ui-kit`: `useRecordForm` and its `RecordForm` type, `SaveState`, and `SaveNotice` (someone else's change, or a refusal about no one field).
- Admin: `SaveState.tsx` wraps the kit's. FormView is unchanged.
- No server change: the platform already refuses a stale save (409) and names the fields of an invalid one (417).
