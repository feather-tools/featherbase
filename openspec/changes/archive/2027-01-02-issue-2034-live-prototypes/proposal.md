## Why

A screen is agreed from a prototype, and the prototype has been a drawing: plain HTML in the look kit, or a page of the UI Lab with a pretend server. Its sidebar is a placeholder, its controls are copies, and whoever draws it ends up making controls of their own. What is agreed is then not what gets built (#2034).

## What Changes

- A prototype is a page in a real local Featherbase: the real sidebar and top bar, the kit's own parts, made-up data. One command, `pnpm prototype`, starts a scratch site of the checkout's own and says where to look.
- A prototype of a platform screen is one file, shown in the Admin's frame with a switch between populated, empty, loading, failed and no access. A prototype of an app's screen is the app's own screen on the issue's branch.
- A prototype is held to the kit: a control, a colour or a style of its own fails a check. A part the kit lacks is put in a marked box and listed, never styled by hand.
- On request the same page becomes one HTML file, for a tablet or for someone without the code.
- **BREAKING**: the look kit's prototyping side (guide, starter, gallery), the UI Lab and the component gallery are removed, with the mockups drawn in them. The plain classes a runtime page loads stay, as the page look. A part is looked up in Storybook.

## Capabilities

### New Capabilities

- `prototypes`: how a screen is tried out before it is built, and what a prototype may be made of.

### Modified Capabilities

- `native-prototype-library`: removed whole; the states switch is carried into `prototypes`.

## Impact

- New: `tools/prototype.mjs`, the Admin route `/featherbase/admin/prototype/<name>` (development only; a production build has neither the route's page nor a prototype), `PrototypeFrame`, `NotInKit` and `usePrototypeRows` in the kit, `apps/web/src/prototypes/`, and made-up tickets for the site `made_up_client/tickets-only`.
- Removed: `packages/ui-kit/look-kit/` (its classes for runtime pages move to `packages/ui-kit/page-look/`), `apps/web/prototype.html`, `apps/web/gallery.html`, `apps/web/src/gallery/`, and five mockup folders under `docs/design/mockups/`.
- The UI route of the `issue-workflow` skill still says "mockups". That skill comes from the template, and changes there (listed in the PR).
- No migration. No deployed site changes.
