# Files and Sharing

## REMOVED Requirements

### Requirement: A private file opens through a short-lived link

**Reason**: Its link kept working after a share was taken back. A shared record's files must close with the share.
**Migration**: The two requirements below replace it. A link got through a role keeps working for its short time, as before.

## ADDED Requirements

### Requirement: A private file's link works for a short time

Opening a private file SHALL check the viewer's access at that moment and
hand back a link that keeps working on its own, without asking them to sign
in again, only for a short time. That link works until it expires, even if
the viewer's role loses the file in the meantime.

#### Scenario: A link outlives a role's access

- **WHEN** a user opens a private file through their role, and the role
  loses that access moments later
- **THEN** the link they already have keeps working until it expires

### Requirement: A shared record's files close with the share

Someone who reaches a private file only because its record is shared with
them SHALL be checked each time they open it, so it closes the moment the
share is taken back or ends.

#### Scenario: The address in hand stops opening the file

- **WHEN** a user opens a private file on a record that is only shared with
  them, and the share is taken back moments later
- **THEN** the address they already have no longer opens the file
