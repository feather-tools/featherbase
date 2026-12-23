# Rights Inside An App

## ADDED Requirements

### Requirement: A person is given an app, at a level

A person SHALL be able to use an app that is given by level only while the app is on their list of apps, at one
level, and not past its end date. An app that declares no rights, roles or grants SHALL have one level that allows
everything in it. Only a System Manager SHALL give, take or change this, and a System Manager SHALL be able to use
every app. A role named for a level that is ticked on a person by hand SHALL count for nothing.

#### Scenario: An app that declares nothing

- **WHEN** a System Manager gives a person an app that declares no rights
- **THEN** the person can open it and read, add, edit and delete its records, and a person who was not given it
  can do none of these

#### Scenario: An end date passes

- **WHEN** a person was given an app until a day that is over
- **THEN** they can no longer read its records or use its actions

#### Scenario: A level's role ticked by hand

- **WHEN** a person who was not given an app holds the role of one of its levels by hand
- **THEN** they can read none of its records

### Requirement: A level says what its people may do with records

An app SHALL be able to declare named levels. A level SHALL say, for each of the app's Tables, whether its people
may view, add, edit and delete: no, their own, or all. The server SHALL hold to it for reading, lists, search,
saving, deleting, importing and connected assistants alike. A level SHALL NOT allow editing or deleting more
records than it allows viewing.

#### Scenario: Their own and all

- **WHEN** one person holds a level that views their own claims and another holds a level that views all
- **THEN** the first sees only the claims they made, by list, by search and through a connected assistant, and
  the second sees every claim

#### Scenario: A mistake in the declaration

- **WHEN** an app's levels name a Table or an action the app does not have, include each other in a circle, or
  allow editing what they do not allow viewing
- **THEN** the app is refused when it loads, and the refusal names the mistake in words

### Requirement: Using an action gives what the action does

An app's action SHALL be usable only by a person whose level, or an exception of their own, includes it. An
action SHALL declare the Tables it changes; while it runs it SHALL be able to write those Tables for a person who
could not edit them by hand, and only on a record that person can view. Columns an app declares as set only by
actions SHALL be refused when a person at any level sets them by hand.

#### Scenario: Approving without the right to edit

- **WHEN** a person whose level may view every claim, edit only their own, and use Approve approves another
  person's claim
- **THEN** the claim is approved, and the same person setting its status by hand is refused

#### Scenario: An action outside the level

- **WHEN** a person whose level does not include Approve tries to approve a claim
- **THEN** it is refused

#### Scenario: An action on a record the person cannot see

- **WHEN** a person who views only their own claims uses an action of their level on someone else's claim
- **THEN** it is refused and the claim is unchanged

#### Scenario: The buttons on a record

- **WHEN** a person opens a record
- **THEN** it offers the actions their level allows that fit the record's step, and no others

### Requirement: A site may change a level, and allow one person one more thing

A System Manager SHALL be able to change what a level allows on their site. The change SHALL be shown as this
site's own beside what the app says, SHALL stay when the app is upgraded, and SHALL be able to be put back. A
System Manager SHALL be able to allow one person one more thing in an app they have, with a reason and an optional
end date. An exception SHALL NOT allow editing or deleting records the person cannot view.

#### Scenario: A level changed on the site

- **WHEN** a System Manager lets a level delete its people's own claims, and later puts the level back
- **THEN** people at that level can delete their own claims in between, and not after

#### Scenario: An exception needs a reason

- **WHEN** a System Manager allows a person an action without saying why
- **THEN** it is refused

### Requirement: One screen says why a person can do something

For a person and an app, the platform SHALL say each thing the person can do and where the right comes from: their
level as the app says, their level as changed on this site, an exception with who allowed it, when and why, or
being a System Manager. A person SHALL be able to read this about themselves; only a System Manager about others.

#### Scenario: An exception is named

- **WHEN** a person at one level was also allowed an action of a higher level
- **THEN** the explanation lists that action with who allowed it, the day and the reason, and lists their other
  rights as coming from their level
