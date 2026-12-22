## Why

The Admin's form shows a record's saved state, says when someone else changed it, keeps a stale save from overwriting their change, and warns before leaving unsaved edits. A package's page had none of these unless it wrote them itself: Tickets wrote part, and silently drops edits when the record changes. Issue #1671; the field errors landed first (#1717).

## What Changes

- The UI kit gets `useRecordForm({ table, row })`: the record read live, the values being edited, whether they are saved, saving with the record's stamp, and each field's error from a refused save.
- The Admin's form's notice, "This record was changed in another session.", moves into the kit, and both use it:
  - it shows whenever someone else changed the record, and waits for Refresh;
  - a save made over their change is refused, keeps what was typed, and shows the notice;
  - Refresh with unsaved edits asks first, saying they will be lost.
- Telling one's own save from someone else's compares the record's stamp. The Admin's 2-second mute after a save goes, so a change made within it is no longer missed.
- The "Leave without saving?" dialog moves into the kit; the Admin opens it from its router, as before.
- The kit's `SaveState` shows "Not saved" or "✓ Saved", and when and by whom it last changed. The Admin's own is now a thin wrapper that gives it the person's link.
- While edits are unsaved, leaving the page or reloading it asks first.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `core-forms`: a package's form saves as safely as the Admin's; a refused stale save shows the notice; a change just after one's own save is told; Refresh with unsaved edits asks first.

## Impact

- `@featherbase/ui-kit`: `useRecordForm` and its `RecordForm` type, `SaveState`, and `SaveNotice` (someone else's change, or a refusal about no one field), `ChangedElsewhere` and `useChangedElsewhere`, `LeaveWarning`.
- Admin: `SaveState.tsx` wraps the kit's; FormView uses the kit's notice, its watch on the record and the leave dialog, in the lines they replace. The notice said "document", which CONTEXT.md retires.
- No server change: the platform already refuses a stale save (409) and names the fields of an invalid one (417).
