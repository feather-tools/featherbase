## MODIFIED Requirements

### Requirement: A stopped import adds no row twice unasked

When an import into an existing table stops with rows sent, or perhaps sent, it
SHALL say how many were sent. Without a matching column it SHALL then ask before
adding the file's rows again, saying that the import did not finish: on any page
of that browser, in the Admin or an app, until the file is in or the person
signs out. On an app's page, no other file SHALL be taken while a check or an
import is running.

#### Scenario: The connection drops part-way

- **WHEN** an import of 700 new rows, without a match, loses its connection
  after the first 500 were sent, and the person presses Import again
- **THEN** the import has said that the first 500 of 700 were sent, and asks
  before adding the rows again

#### Scenario: Pressed again in the Admin

- **WHEN** the same happens in the Admin
- **THEN** it says the same and asks the same, and does not say that the
  choices changed

#### Scenario: The page is reloaded, or another tab opened

- **WHEN** an import stopped, or its page was reloaded while rows were on their
  way, and the person picks the same file again, there or in another tab
- **THEN** it says that an import of this file did not finish, and asks before
  adding the rows again

#### Scenario: Another person on the same browser

- **WHEN** someone else signs in and picks that file
- **THEN** the first person's unfinished import is not mentioned to them
