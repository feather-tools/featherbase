## Why

An assistant's comment reads as if its person had typed it (#1955). A change the same assistant makes says "via" its name, so people trust the missing mark on a comment to mean "by hand", and it doesn't.

The server already keeps who wrote and who changed each comment, in the comment's own history. Nothing read it.

## What Changes

- A comment, question, note, decision or reply an assistant writes says "via" its name after its writer, wherever the comment is shown, and to other assistants that read it.
- The mark says who wrote it. When the other of the two later changes it, that is said as well: "edited via Claude" on one written by hand, "edited by hand" on one an assistant wrote.
- Comments assistants wrote before this change are marked too, from the same history. No stored data changes.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-access`: a comment written or changed through an agent says so.

## Impact

- The Admin's record page and panel, the comments panel in apps, Questions And Notes, and what an assistant reads around a row.
- The history the mark comes from is written by the server alone, so no page, save, import or assistant can set it or take it away.
