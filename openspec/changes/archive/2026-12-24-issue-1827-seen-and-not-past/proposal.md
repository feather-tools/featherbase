## Why

An independent check of the new panel (#1827) found two gaps. A comment posted while View shows only another kind is saved but not seen, so it looks lost. And a question can be "needed by" a day that has already passed, which makes it overdue the moment it is asked.

## What Changes

- Posting a comment that View would hide shows everything again, as following a link to a hidden comment already does.
- A question isn't asked with a day that has passed: the box says so before it is sent, and the server refuses it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: what a new comment does to what is shown, and which day a question may be needed by.

## Impact

- **ui-kit:** the panel and its writing box.
- **server:** the rules of a new question. Questions already asked are not touched.
