# Files and Sharing

## Purpose

A file the user uploads is a row in its own right, not just something
attached to a form, so it can be found and managed on its own, and kept
private or opened to anyone with its link.

## Requirements

### Requirement: Find and manage a file on its own

The user SHALL be able to find, open and remove an uploaded file directly,
not only from the row it was attached from.

#### Scenario: Find a file outside its row

- **WHEN** the user looks through the list of uploaded files rather than
  opening the row a photo was attached to
- **THEN** the photo is there, with the row it belongs to

### Requirement: Removing a file removes its content

Removing an uploaded file SHALL also remove what was stored, so nothing is
left behind and its link stops working.

#### Scenario: A removed file's link stops working

- **WHEN** the user removes one of two files attached to a row
- **THEN** that file's link no longer opens
- **AND** the other file still opens

### Requirement: Attach only to what you can read

A file SHALL only be attached to a row, or to a table, that the uploader can
read, and a refused upload stores nothing.

#### Scenario: Attaching to a row the user can't see

- **WHEN** a user with no access to a row tries to upload a file attached to it
- **THEN** the upload is refused and no file is stored

### Requirement: Pictures get a small preview

An uploaded picture SHALL come with a small preview that lists and attachment
panels show instead of loading the full-size original. Other kinds of file
get none.

#### Scenario: A picture and a document

- **WHEN** the user uploads a wide photo and a text document
- **THEN** the photo has a small preview no larger than a thumbnail, with its
  proportions kept
- **AND** the document has no preview

### Requirement: A file is public or private

Uploading a file SHALL let it be marked private. A public file opens for
anyone with its link; a private one SHALL require the same access as
whatever it's attached to before it opens.

#### Scenario: A private file needs access to open

- **WHEN** a user without access to a row tries to open a private file
  attached to it
- **THEN** opening it is refused

#### Scenario: A public file opens freely

- **WHEN** anyone follows a public file's link
- **THEN** it opens without needing to sign in

### Requirement: An uploaded file never runs as part of Featherbase

A file SHALL open in place only when it is a kind the browser shows without
running anything, such as a picture, a PDF, plain text, or sound or video in a
common format. Any other file, a web page or a drawing that can carry script
among them, SHALL download instead.

#### Scenario: An uploaded web page

- **WHEN** someone uploads a web page and another user opens its link
- **THEN** the file downloads; nothing in it runs inside Featherbase

#### Scenario: A file whose declared kind hides a web page

- **WHEN** a file's declared kind lists plain text followed by a web page, at upload or edited later
- **THEN** the browser is told only the first, plain kind, so the file never opens as a page

#### Scenario: A picture still shows

- **WHEN** a user opens an uploaded photo or PDF
- **THEN** it shows in the browser as before

#### Scenario: A video in a common format plays

- **WHEN** a user opens an uploaded MP4 video or MP3 recording
- **THEN** it plays in the browser

#### Scenario: A file declared as an unusual kind of sound or video

- **WHEN** someone uploads a file declared as a kind of sound or video that is not a common format
- **THEN** the file downloads instead of opening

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

### Requirement: Stored content cannot be claimed through a file edit

Uploading SHALL be the only way a user assigns stored content to a file. Creating a file by supplying a stored location, or editing it to claim a different one, SHALL be refused.

#### Scenario: Claim someone else's private upload

- **WHEN** the user creates another file referring to someone else's private upload
- **THEN** the save is refused and the original upload remains unchanged

#### Scenario: Replace an upload's stored content reference

- **WHEN** the user edits a file to refer to a different upload's stored content
- **THEN** the save is refused and both uploads remain unchanged

### Requirement: Attach a file to a row you may change

Someone who may change a row SHALL be able to attach a file to it, even without access to files
in general; anyone else SHALL need access to files to upload one. A refused upload SHALL store
nothing.

#### Scenario: A photo on a row the user may change

```gherkin
Given the user may change the order "SO-0001" but has no access to files in general
When the user attaches a photo to the order
Then the photo is attached to the order and the user can open it
```

#### Scenario: A row the user may only read

```gherkin
Given the user may read the order "SO-0001" but not change it, and has no access to files in general
When the user tries to attach a photo to the order
Then the upload is refused and nothing is stored
```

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

### Requirement: Everyone who can open a record sees its files

Whoever can open a record SHALL see the files on it and open them, without any access to files in general. Someone who can't open the record SHALL be able to neither list its files nor open a private one, even with its address. A file put in one of the record's fields, or a sub-table's, that the user may not read is the exception ("A restricted column covers its files").

#### Scenario: A reader of the record sees its files

```gherkin
Given the private file "quote.pdf" on the order "SO-0001"
And the user may read the order but has no access to files in general
When the user looks at the order's files
Then "quote.pdf" is listed and opens
And the user is not offered to add or remove a file
```

#### Scenario: Someone who can't open the record

```gherkin
Given the private file "quote.pdf" on the order "SO-0001"
And the user can't open the order
When the user asks for the order's files, and for "quote.pdf" by its address
Then both are refused
```

### Requirement: A record's files are the same on every page

An app's page SHALL be able to show a record's files with the platform's own component, and declare nothing to do it. The files it shows and the changes made there SHALL be the same as in the Admin.

#### Scenario: A file added on an app's page and one added in the Admin

```gherkin
Given a Task of the app "other", whose Table offers files
When "photo.png" is added to the Task on the app's page
Then the Admin's form for the Task lists "photo.png"
When "notes.txt" is added to the Task in the Admin
Then the app's page lists "photo.png" and "notes.txt"
When "photo.png" is removed on the app's page
Then the Admin's form for the Task lists only "notes.txt"
```

### Requirement: A file added to a record is private

A file added from a record's list of files SHALL be private, so it opens only for someone who can open the record.

#### Scenario: Following the address signed out

```gherkin
Given the user added "notes.txt" to a Task from its list of files
When someone who is not signed in follows the file's address
Then it does not open
```

### Requirement: A file put in a record's column is private unless its column says otherwise

A file put in a record's file column SHALL be private, in the Admin and on any app's page, so it opens for whoever may open the record. A column whose files people see without opening its record SHALL say so in its metadata; only the platform and an app's manifest SHALL say it, and only on a file column. The Admin SHALL show which a column is and offer no way to change it.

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

### Requirement: A sub-table row's file belongs to the record

A private file in a sub-table row's file column SHALL belong to the row's record: it opens for whoever may open that record, and for nobody else. Moving or deleting the row SHALL leave the file on the record. A file put on a row itself, in none of its columns, SHALL stay with the row and open as the record does. A record's list of files SHALL leave out a file kept in a sub-table, or a sub-table column, that the reader may not read.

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

### Requirement: A restricted column covers its files

A file put in a column of a record, or of one of its sub-tables, SHALL be seen and opened only by someone who may read that column as well as the record, also after the file has left the column.

#### Normative details for the whole requirement

This SHALL hold for the record's list of files, the list of all files, the file's address and a link made for it. Someone with whom the record is shared reads every column, and so every file. A file chosen for a column of a record not saved yet SHALL be seen by its uploader and by those who may read that column. The file SHALL count as put in another column only by a change that takes it there, made by someone who may read the first one, once the first one no longer holds it. While a restricted column holds a file, the file SHALL be closed to whoever may not read that column, whatever other column it was put in. A renamed column SHALL keep its files. When a column is taken off the Table, the files of an open one SHALL stay as open as the record, and those of a restricted one SHALL be left to System Managers.

#### Scenario: A payslip is replaced

- **WHEN** a manager puts a payslip in a restricted column and later replaces it with another
- **THEN** someone who may read the record but not that column sees neither payslip among its files
- **AND** neither opens for them by its address, and both open for the manager

#### Scenario: A payslip chosen and never saved

- **WHEN** a manager chooses a payslip for the restricted column of a saved record and leaves the form without saving
- **THEN** someone who may not read that column does not see the file

#### Scenario: The payslip's line is deleted

- **WHEN** a line holding a payslip in a restricted column is deleted from a record
- **THEN** the payslip stays with those who may read that column

#### Scenario: Naming the file in an open column

- **WHEN** someone who may not read the restricted column puts the payslip's address in a column they may change
- **THEN** the payslip still does not open for them
- **AND** nor does it once a manager saves something else on the record

#### Scenario: An open file column is taken off the Table

- **WHEN** a System Manager takes an open file column off a Table
- **THEN** the files that were in it still open for whoever may open the record

#### Scenario: Moving the file to an open column

- **WHEN** a manager takes the file out of the restricted column and puts it in an open one
- **THEN** it opens for everyone who may open the record

### Requirement: A file opens as the account the page is using

A file in a record's list SHALL open as the account the page is signed in as, whichever account the browser signed in last. A file that is not of a kind shown in place SHALL be saved, never opened.

#### Scenario: Two accounts in one browser

- **WHEN** a page signed in as Asha lists a private file, and the browser's own sign-in is Ravi's, who may not open the record
- **THEN** pressing the file opens it

#### Scenario: A web page among a record's files

- **WHEN** the user presses an uploaded web page in a record's list of files
- **THEN** it is saved, and nothing in it runs
