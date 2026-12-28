## Why

A record's tags already work on any app's page (#1653), but nothing shows it on a page an app really has: the test mounts the component by itself, and only as an administrator. The next builders, the bell (#1669) first, are not pointed to how a part of the UI kit gets its data (#1656).

## What Changes

- The made-up app `visits` shows a visit's tags on its page, with nothing declared on the page beyond naming the visit.
- A scenario covers an ordinary person: someone who may only read a visit sees and changes its tags on the app's page, and the Admin shows the same.
- How a part gets its data is written once, at the head of `packages/ui-kit/src/platform.ts`, and `CLAUDE.md` points to it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trusted-runtime-packages`: a scenario for a person who may only read the record.

## Impact

- `test-apps/visits`, web tests, a code comment and `CLAUDE.md`. No platform behaviour changes.
