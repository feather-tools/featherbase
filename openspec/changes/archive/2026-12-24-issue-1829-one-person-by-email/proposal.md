## Why

An app's page says of a named person that they "are told" by email. Whether that is true depends on the site's mail server and on that person having a usable address, which an app is never shown (#1829).

## What Changes

- An app's reads and actions can ask whether an email sent now would reach one person. The answer is yes or no, never the address nor the reason.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `trusted-runtime-packages`: an app asks whether one person can be reached by email.

## Impact

- **Server:** `mail.reaches(person)` beside `mail.leavesSite`, decided by the rule that sends the email.
