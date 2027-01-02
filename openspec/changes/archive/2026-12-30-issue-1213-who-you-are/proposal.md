## Why

Someone new who is not on the staff got an account that says nothing of who they are, so whoever gives them access has to ask around. And staff who connect their account never saw what is known of them, right or wrong (#1213; the owner agreed to the mockup on 30-Dec-2026).

## What Changes

- After "I Don't Have a StyleHR ID", they say what they are, what they do, for whom and with whom, and who should know.
- After a staff ID connects, they see what is known of them and can correct it; a correction is a ticket with the old and the new.

## Capabilities

### New Capabilities

### Modified Capabilities

- `sign-in-and-accounts`: what a first sign-in asks and shows.

## Impact

- A new platform Table, Introduction, that only the server writes. Migration 0238.
- The people search answers somebody who has no account here yet: by name only, a few at a time, and only in the browser that has just proved a Google or Microsoft account. The owner's decision.
- The staff service itself is not written to: Featherbase only reads from it.
