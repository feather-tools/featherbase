## MODIFIED Requirements

### Requirement: An account is linked to the person who uses it

When exactly one person has an account's email, the sync SHALL link the account
to that person. Every other account a person uses SHALL get one ticket asking
the MotherDuck reviewer to link it, naming the people whose names it reads as, each by
their line (`person-line`) as the reviewer may read it;
the ticket SHALL close itself once the account is linked. An account a program
uses gets no ticket.

#### Scenario: Linked by email

- **WHEN** an account's email is the email of exactly one person
- **THEN** the account is linked to that person, and no ticket is raised

#### Scenario: Linked by hand

- **WHEN** an account has no email that names one person
- **THEN** one ticket asks the reviewer to link it, and once someone sets its
  person, the next sync closes the ticket

### Requirement: A System Manager links accounts to people from one screen

The Admin SHALL have a screen, for System Managers only, that lists the
MotherDuck Accounts used by people and not yet linked, with the people each
username reads as offered as choices. Each choice, and the person of an account
already linked, SHALL read their line (`person-line`), and a linked person's name
SHALL open their record. Choosing one SHALL link the account to
that person at once, and the choice can be undone. The screen SHALL also queue
the sync on request, so the tickets of linked accounts close without waiting for
the daily run.

#### Scenario: Linking a suggested person

- **WHEN** a System Manager opens the screen and picks one of an account's
  suggested people
- **THEN** the account is linked to that person, it leaves the accounts to link,
  and the next sync closes its ticket

#### Scenario: Someone who is not a System Manager

- **WHEN** someone who is not a System Manager asks for the screen's list
- **THEN** they are refused
