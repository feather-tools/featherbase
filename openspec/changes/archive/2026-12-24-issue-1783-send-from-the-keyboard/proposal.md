## Why

In a record's conversation nothing is sent from the keyboard. The owner tried Cmd+Enter and Enter while answering and editing, and neither did anything (#1783).

## What Changes

- Cmd+Enter, or Ctrl+Enter, sends from every box of a conversation, exactly as pressing the box's own button does.
- Enter alone makes a new line. In the one-line ticket title it sends.
- While a list of people is open, Enter chooses from it and sends nothing.
- A small hint beside the button names the keys, as the person's own computer writes them.

Recommended to the owner and not confirmed yet: which keys send, and the hint's words.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: what is written in a conversation can be sent from the keyboard.

## Impact

- **UI kit:** the conversation's boxes, in the Admin, on every app's page and in Questions And Notes. Apps get it at run time, with nothing to set.
- **Server:** nothing.
