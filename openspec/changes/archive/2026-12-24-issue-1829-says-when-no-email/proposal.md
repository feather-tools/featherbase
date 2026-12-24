## Why

A site with no mail server keeps every email inside Featherbase, in the Email Sink, and yet its Email Queue says "sent" and an app's page can tell a person someone was "told by email" (#1829). Several people were never told, and nobody noticed for days.

## What Changes

- An email that was only stored reads "Stored, not sent" in the Email Queue.
- An app's reads, actions and jobs can ask whether email leaves this site, so its page says "by email" only when it is true.
- On a production site with no mail server, Instance Health says "This site sends no email" and how to set it up.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `notifications-email-and-webhooks`: what the Email Queue says of an email nobody received.
- `trusted-runtime-packages`: an app asks whether email leaves the site.
- `instance-health`: a production site without a mail server.

## Impact

- **Server:** the send job, the app contexts (`mail.leavesSite`, and `email.leavesSite` in a job), one health check, one migration adding the choice to the Email Queue's status.
- **Not changed:** rows already in the Email Queue stay as they are, and an email that was stored is not sent later when a mail server is connected. A development site shows nothing new.
