## Why

× takes a tag off a record at once, which is wanted. But the only way back is to type it again, and nothing says who took it off: someone took "urgent" off a visit by mistake, and nobody noticed for a day.

## What Changes

- Beside the tags, the page says what was just taken off, with an Undo for each.
- A record's history says who added and removed which tag, on an app's page and in the Admin.
- The made-up app `visits` shows a visit's history on its page.

## Capabilities

### New Capabilities

### Modified Capabilities

- `assignments-tags-and-rules`: a tag just taken off can be put back, and a record's history tells of its tags.

## Impact

- The tags routes, the kit's `Tags`, `Comments` and the words of a record's history, `test-apps/visits`, tests. No migration: tags added before this have no history.
