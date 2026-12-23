# Actor Names

## Purpose
Wherever Featherbase or an app shows who did something — gave a role, set a limit, shared a row,
wrote a comment or a version — the reader sees a name they understand: a person's display name, a
service account as automation, a system step as a phrase. Who acted is not hidden from the people
who see it done; nothing else about them travels with the name.

## Requirements

### Requirement: Who did something is named to those who see it done

Where the platform shows who gave a role, set a limit, shared a row, wrote a comment or a
version, made, last changed or retired a row, or archived a Table — on a row or Table the viewer
may read — it SHALL name that person by their display name even when the viewer may not read
Person. It SHALL NOT show their address or opaque id. A system step SHALL read as a phrase
("Staff roster sync", "Google sign-in").

#### Scenario: A role given by someone the viewer may not read

- **WHEN** a System Manager named "Made-up Director" gives a person a role, and that person may not read Person
- **THEN** the person's "What you can see" page reads "given by Made-up Director"
- **AND** never "Unnamed person"

#### Scenario: Who made a row the viewer may read

- **WHEN** a reader who may not read Person opens a list whose rows someone else made
- **THEN** the "Created by" column names that person

### Requirement: An automation's given name is for those who see what it did

An automation SHALL be named by the name an administrator gave it only to those who see what it did, and to those who may read it.

#### Scenario: An automation that did nothing the viewer sees

- **WHEN** someone who may not read automations asks for the name of one that did nothing they can see
- **THEN** they do not learn the name an administrator gave it

### Requirement: An app names only the automations of its own data

An app SHALL be able to ask for the names of whoever acted on its own data: who created or last
changed one of its rows, or made, changed or decided one of its change proposals. A person is
named whether or not they acted. An automation that never touched the app's data SHALL come back
unnamed.

#### Scenario: An unrelated automation is not named

- **WHEN** an app asks for the names of an automation that wrote one of its rows and of one that never touched its data
- **THEN** the first is named and the second is not
