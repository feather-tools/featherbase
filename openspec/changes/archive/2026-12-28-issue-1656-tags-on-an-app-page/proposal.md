## Why

A record's tags already work on any app's page (#1653), but nothing shows it on a page an app really has: the test mounts the component by itself, and only as an administrator. The next builders, the bell (#1669) first, are not pointed to how a part of the UI kit gets its data (#1656).

## What Changes

- The made-up app `visits` shows a visit's tags on its page, with nothing declared on the page beyond naming the visit.
- A scenario covers an ordinary person: someone who may only read a visit sees and changes its tags on the app's page, and the Admin shows the same.
- Tags are on for every Table until an administrator switches them off, and are offered only where the server would take one.
- Tags sit on a line of their own under a record's heading, each in its own colour. "+ Tag" opens the tags the whole Table already uses, the most used first, to pick from or add to.
- How a part gets its data is written once, at the head of `packages/ui-kit/src/platform.ts`, and `CLAUDE.md` points to it.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trusted-runtime-packages`: a person who may only read the record, and a Table that does not offer tags.
- `record-workspace`: tags are on by default.
- `assignments-tags-and-rules`: the tags in use are offered to whoever is tagging.

## Impact

- `test-apps/visits`, the kit's `Tags`, the record's page in the Admin and in the kit's list, one new read on the server (`GET /api/tags/:table`), tests and `CLAUDE.md`. Finding records by tag is its own piece of work (#1867).
