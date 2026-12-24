# A reply to a question is its answer

Issue: [#1794](https://github.com/feather-tools/featherbase/issues/1794). Decided by the owner on 24-Dec-2026: "Always, if there is a question, somebody replies, then that's assumed as the answer."

## Why

A question has two buttons, Answer and Reply. Only one of them settles it, and people can't tell which.

## What people get

- One button to write under a question: Reply.
- The first reply to a waiting question answers it.

## Capabilities

### Modified Capabilities

- `comments-and-history`: what answers a question.

## Not in this change

- Questions already waiting keep waiting, even where somebody had replied under them.
