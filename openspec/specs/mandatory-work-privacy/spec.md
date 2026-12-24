# Mandatory Work Privacy

## Purpose

Keep protected work accessible only to admitted people, with creator-only personal work even for administrators.

## Requirements

### Requirement: Private work has no administrator exception

An app MAY require membership and creator-only access to its work. When it does, administrative privileges and individual sharing grants SHALL NOT override those restrictions.

#### Scenario: An administrator searches for another person's draft

- **WHEN** an administrator searches or browses an app that keeps a member's draft private
- **THEN** the draft and its attached conversation are absent
- **AND** following a link to either refuses access

### Requirement: Membership changes apply immediately

Removing a person's required membership SHALL prevent subsequent reads, edits and change notifications for the protected work.

#### Scenario: Membership ends while work is open

- **WHEN** a person's membership is removed while they have shared work open
- **THEN** their next read or edit is refused and they receive no further change notifications for it

### Requirement: Members can identify their teammates

A member of a protected workspace SHALL be able to choose other admitted people by display name without receiving access to their Person records or contact details. Non-members, including administrators without membership, SHALL NOT use that directory.

#### Scenario: A member chooses a respondent

- **WHEN** a member opens the workspace's people picker
- **THEN** it lists current members' names and identifiers
- **AND** it does not include non-members or expose email addresses

### Requirement: The record of an import is as private as its rows

The Import Log and the history of file imports SHALL show an import into
protected work only to the person who did it and to people who may see every row
it wrote, as the rows are now. An import that recorded no rows, or some of whose
rows are gone, SHALL be shown only to the person who did it. Administrators
SHALL have no exception.

#### Scenario: A member imports private rows

- **WHEN** a member imports rows that are not shared, and an administrator opens
  the Import Log or asks an agent for it
- **THEN** that import is not there, and the member still finds it

#### Scenario: The rows are shared later

- **WHEN** the member shares every row of that import
- **THEN** the administrators who are members find it in the Import Log

#### Scenario: An administrator asks to delete such an import permanently

- **WHEN** an administrator asks what is left of an import into protected work, or
  asks to delete it permanently
- **THEN** the answer is the one for an import that never was
