## Why

Only an answered question can be closed. The owner asked how to close one, and one that no longer matters has to be answered by its own asker first (#1787).

## What Changes

- The person who asked can close their question while it still waits, saying why if they like. The owner chose this from three drawings: "Close with a reason".
- The person it was with gets one notice, with the reason.
- A question answered in the meantime is not closed unread.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: the person who asked can close a question nobody has answered.
- `notifications-email-and-webhooks`: the person a question was with is told it needs no answer.

## Impact

- **Server:** the call that closes a question takes words; one new column on a comment keeps them.
- **UI kit:** the question's buttons and one more small form, in the Admin, in every app and in Questions And Notes.
