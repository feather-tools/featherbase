## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: A restricted column covers its files

A file put in a column of a record, or of one of its sub-tables, SHALL be seen and opened only by someone who may read that column as well as the record, also after the file has left the column.

#### Normative details for the whole requirement

This SHALL hold for the record's list of files, the list of all files, the file's address and a link made for it. Someone with whom the record is shared reads every column, and so every file. The file SHALL count as put in another column only when someone who may read the first one moves it there. A renamed column SHALL keep its files; once a column is gone from the Table, its files SHALL be left to whoever reads every column of the record.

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
