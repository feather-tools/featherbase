## ADDED Requirements

### Requirement: A file put in a record's column is private unless its column says otherwise

A file put in a record's file column SHALL be private, in the Admin and on any package's page, so it opens for whoever may open the record. A column whose files people see without opening its record SHALL say so in its metadata; only the platform and an app's manifest SHALL say it, and only on a file column. The Admin SHALL show which a column is and offer no way to change it.

#### Scenario: A photo on a record is private

- **WHEN** someone attaches a photo to a record in the Admin, and a person who may not open that record follows the photo's link
- **THEN** it does not open for them, and it opens for everyone who may open the record

#### Scenario: The site's logo stays public

- **WHEN** someone uploads the site's logo in System Settings
- **THEN** it shows on the sign-in page, before anyone signs in

#### Scenario: An app may make only a file column public

- **WHEN** an app's manifest says a text column's files are public
- **THEN** the app is refused, saying only a file column's files can be public

### Requirement: A file chosen on a record opens with the record once it is saved

Saving a record, new or changed, SHALL tie to it, in the same change, each private file its own file columns point to that the person saving uploaded for that Table and that no record holds yet. No other file SHALL be tied, and a refused save SHALL tie none.

#### Scenario: A new note's photo

- **WHEN** a writer chooses a photo for a new inspection note and saves it
- **THEN** everyone who may read the note opens the photo

#### Scenario: A photo a page chose for a saved note

- **WHEN** an app's page uploads a photo for the notes Table without naming the note, and saves it onto an existing note
- **THEN** everyone who may read the note opens the photo

#### Scenario: A note that could not be saved

- **WHEN** a writer chooses a photo for a new note and the save is refused
- **THEN** nobody else can open the photo

#### Scenario: An abandoned upload stays apart

- **WHEN** a writer uploaded a photo on a form they left, then saves another note with a different photo
- **THEN** only the saved note's photo is tied to it
