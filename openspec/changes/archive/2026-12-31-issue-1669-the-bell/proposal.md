## Why

The bell is a number that cannot be pressed, and only people who can use the Admin see it. Nothing marks a notice as
read, so the number only grows. An app's page or reason is dropped, and an app's action can only send an email (#1669).
Step 1, that only you read your notices, is built and archived (`2026-12-28-private-notices`).

## What Changes

- Everyone signed in gets the bell, in the Admin, on the account pages and in every app.
- Pointing at it shows the newest notices. Pressing it opens the list, which stays while the user works through it.
- A notice says who it is from, what happened and what it is about, and opens that record or page.
- A notice is read when the user opens it or ticks it, or all at once, with Undo. Answering or closing a question settles it.
- An app's action tells a person with the same call as its scheduled job.
- The platform tells people about access: asked for, given, declined.
- A tester viewing as someone reads that person's list and can mark nothing.

## Capabilities

### Modified Capabilities

- `app-navigation`: the bell is for everyone signed in.
- `notifications-email-and-webhooks`: what a notice says and opens, reading it, and who can send one.

## Impact

One migration adds columns to the Notification Log and changes no words. The four places that write a notice call one
function. Decided by the owner on 28-Dec-2026, in the comments of #1669.
