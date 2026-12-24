## MODIFIED Requirements

### Requirement: A stopped import adds no row twice unasked

When an import into an existing table stops with rows sent, or perhaps sent, it
SHALL say how many were sent. Without a matching column it SHALL then ask before
adding the file's rows again. While the server has not answered for the rows on
their way, that browser SHALL ask on any page, saying the import did not finish.
On an app's page, no other file SHALL be taken while a check or an import is
running.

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

## ADDED Requirements

### Requirement: A file already imported is asked about

Before an import adds rows without a matching column, it SHALL ask if the person
already imported that file into the table and rows it added are still there, and
say which file, when and how many rows, as far as Past imports would tell them.
Only the person's own imports SHALL count. An import SHALL go on when this can't
be answered, or not within two seconds of the database's time.

#### Scenario: The session ended part-way

- **WHEN** an import of 700 rows stops after 500 because the session ended, and
  the person signs in again, on any computer, and imports the same file
- **THEN** it says that they imported the file, when, and that it added 500
  rows, and asks before adding any

#### Scenario: Some rows were refused

- **WHEN** a file of 30 rows went in but for 3 refused ones, and the person
  corrects those and imports the file again
- **THEN** it says that the file added 27 rows, and asks before adding any

### Requirement: The same file is known by its contents, or its name and a row

A file counts as already imported by its contents, under any name, or by its
name and sheet when some of its rows are among those the last import of that
name added; other rows that look the same SHALL NOT count. Nor SHALL an undone
import, nor a file whose rows each carry a value the table takes only once.

#### Scenario: Next week's file has the same name

- **WHEN** a file has the name of an earlier one, and none of its rows are there
- **THEN** it is imported without a question
