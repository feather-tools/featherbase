## Why

The box where comments are written looks the same whatever is being written, and its button says "Comment", "Ask" or "Keep Note" (#1827). The owner found it dull and hard to read.

## What Changes

- Until the user writes, the box is one line, "Write a comment", with Question, Note and Decision beside it.
- Open, it takes the look of what is being written, the same as the finished comment has (#1826), with the four kinds as tabs on top.
- The button says what it does: Post Comment, Ask Question, Save Note, Record Decision. Cancel puts the box away with its words.
- A question reads as a sentence: "For Ravi, needed by 26-Dec". One line under it says what will happen, and changes with the person and the day.
- The box grows with its words up to a limit. What was not sent opens the box again when the user returns.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: how a new comment is written, and what the user is told before a question is asked.

## Impact

- **ui-kit:** the writing box, on every record in every app and the Admin; the look kit draws it too.
- **server:** the people a question may be put to also say whether the user may open each one's record, so the chosen person is a link where they may.
