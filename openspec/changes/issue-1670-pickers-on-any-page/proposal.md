## Why

Packages can't place the Admin's record and person picker. Tickets built its own person picker, and Assets offers plain dropdowns of every asset and person. Issue #1670 asks for the Admin's form parts in the UI kit. The pickers come first, as a PR of their own. Assigning (#1658) and sharing (#1661) each need a person picker too; this change gives all three one picker.

## What Changes

- The Admin's linked-row picker (`LinkControl`) moves into the UI kit as `RecordPicker`, together with the rules for how each Table is searched and named (`pickers.ts`). It reads through the page's platform calls, so it works the same in the Admin and on any package's page.
- `PersonPicker` is `RecordPicker` for people. It searches the server's people directory by name, @username, address or employee code, never by the opaque id, and can leave out people already chosen.
- The picker offers only what the server's search gives this person. A chosen row the person can't read is named neutrally, with no box to change it.
- The Admin's `LinkControl` becomes a thin wrapper. It keeps its own way to the row (show in the pane, open) and "+ Create new", and the names the Admin already batches.
- `test-apps/planner` gets a Site Table and a Lead (a person) on each Job, and its page picks both.

## Capabilities

### Modified Capabilities

- `core-forms`: the linked-row picker on any package's page, and one picker for people.

## Impact

`packages/ui-kit/src/RecordPicker.tsx` and `pickers.ts` (new) and their exports. `apps/web/src/components/LinkControl.tsx` becomes a wrapper, and `apps/web/src/lib/pickers.ts` is removed. `test-apps/planner`. No server, route or data change.
