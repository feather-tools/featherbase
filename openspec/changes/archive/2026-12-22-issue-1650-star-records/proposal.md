## Why

A to-do list grows longer than what a person means to do next. Siraj, 22-Dec-2026: "we want to star certain items. It's a way to pick items that we want to work on." Today only a shared saved view can be starred. A record can't. Issue #1650 holds the agreed design, and the mockups are at `docs/design/mockups/star-records/`.

## What Changes

- Any record of any Table can be starred, from its page or its row in a list. No app declares anything.
- A list keeps its order, and a Starred filter shows only the person's starred rows.
- One Starred page holds a person's stars from every Table, in the order they choose.
- A finished record moves by itself to a Finished group, and comes back if it is reopened. Clear Stars empties that group.
- The sidebar has one Starred row, folded until the person unfolds it.
- Stars are private, and a record the person may no longer open is never shown.

## Capabilities

### New Capabilities

- `starred-records`: starring a record, the Starred page and its order, what happens when a record is finished, and who can see a star.

### Modified Capabilities

None. Stars on shared saved views (#1229) stay as they are.

## Impact

- Server: one new platform table (migration 0194), and routes in a file of their own. Renaming, deleting and purging a row or a Table carries its stars along.
- Shared package: the words that mean finished move here from the UI kit, so the server and the status chips agree.
- Screens: the list, the record page, the sidebar and the new Starred page, once the list redesign (#1623) is on `main`.
- Star counts on saved views (#1250) are not built here, but can be counted from the same rows.
