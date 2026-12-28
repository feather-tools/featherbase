## ADDED Requirements

### Requirement: An email that was only stored is not called sent

While no mail server is connected, an email stays inside Featherbase and reaches nobody. The Email Queue SHALL then
show it as stored, not sent. Connecting a mail server later SHALL NOT send it: what it says may no longer be true
(#1829).

#### Scenario: No mail server is connected

- **WHEN** an email is queued on a site with no mail server and the background worker runs
- **THEN** the Email Queue shows it as "Stored, not sent", and the Email Sink holds it

#### Scenario: A mail server is connected later

- **WHEN** an administrator connects a mail server after an email was only stored
- **THEN** the stored email is not sent, and the next email reads "Sent"
