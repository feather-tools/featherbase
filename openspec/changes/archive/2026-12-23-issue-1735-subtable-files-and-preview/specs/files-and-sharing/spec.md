## ADDED Requirements

### Requirement: A sub-table row's file belongs to the record

A private file in a sub-table row's file column SHALL belong to the record the row is on: it opens for whoever may open that record, and for nobody else, whatever their access to the sub-table or to files in general. Moving the row within the record, or deleting it, SHALL leave the file on the record. A file put on a row itself, in none of its columns, SHALL stay with the row and open as the record does. A record's list of files SHALL leave out a file kept in a sub-table, or a sub-table column, that the reader may not read.

#### Scenario: A photo in a new inspection's line

- **WHEN** a writer adds a line with a photo to a new inspection and saves it
- **THEN** everyone who may read the inspection opens the photo
- **AND** someone who may not read the inspection can't

#### Scenario: Naming someone else's file in one's own row

- **WHEN** a writer puts the address of another person's private file in a line of their own inspection and saves it
- **THEN** the file is not tied to that inspection, and the writer still can't open it

#### Scenario: The line is deleted

- **WHEN** a line with a photo is deleted from an inspection
- **THEN** the photo stays among the inspection's files, and opens for the same people as before

#### Scenario: A photo put on the line itself

- **WHEN** an app's page puts a photo on a saved line, in none of the line's columns
- **THEN** the page finds it on that line, and it opens for whoever may open the inspection

#### Scenario: The inspection's share is taken back

- **WHEN** an inspection shared with someone is no longer shared with them
- **THEN** the photo in its line no longer opens for them

### Requirement: The uploader sees a file before the record is saved

Until a private file uploaded for a Table is on a record, the person who uploaded it SHALL be able to open it while they may read that Table, even without access to read files in general. Nobody else SHALL gain access by this, and the uploader SHALL be given no link that works without being checked. Once the file is on a record, it SHALL open only as that record does.

#### Scenario: A photo on a record not saved yet

- **WHEN** someone whose role may add files but not read them chooses a photo on a new record
- **THEN** the form shows the photo before the record is saved
- **AND** nobody else without access to files can open it

#### Scenario: Once it is on a record

- **WHEN** a file is on a record that its uploader may not open
- **THEN** it does not open for the uploader

## MODIFIED Requirements

### Requirement: A file on a row follows the row's access

A file attached to a row SHALL be listed, opened and removed only by someone
who can open that row, or with whom the row is shared, whatever their access
to files in general.

#### Normative details for the whole requirement

It SHALL be attached to, or moved onto, a row only by
someone who can open that row, and taken off its row only by a System
Manager. A file or comment MAY sit on a file, comment or edit that is itself
on a row, one level deep and no further. A file attached to a whole table, or to nothing, SHALL follow the
access to files, except that its uploader may open one they uploaded for a table
("The uploader sees a file before the record is saved"). On a table whose rows live in an outside source, the files
on its rows SHALL be listed for someone who may read every row of it.

#### Scenario: Files on someone else's row

- **WHEN** a user who may read every file but only their own orders looks
  through the list of files
- **THEN** they see the files on their own orders and none on anyone else's

#### Scenario: Removing a file on a row the user cannot open

- **WHEN** a user who may remove files names a file attached to a row they
  cannot open
- **THEN** it is refused and the file is kept

#### Scenario: Moving a file onto a row the user cannot open

- **WHEN** a user who may edit files moves one of their files onto a row they
  cannot open, or takes it off its row
- **THEN** it is refused and the file stays where it was

### Requirement: A file chosen on a record opens with the record once it is saved

Saving a record, new or changed, SHALL tie to it, in the same change, each private file its own file columns or its sub-table rows point to that the person saving uploaded for that Table, for that sub-table or for that very row, and that no other record or row holds yet. No other file SHALL be tied, and a refused save SHALL tie none.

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
