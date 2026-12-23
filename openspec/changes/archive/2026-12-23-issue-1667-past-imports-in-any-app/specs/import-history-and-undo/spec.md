## ADDED Requirements

### Requirement: Past imports on any app's page

Where an app's page offers importing into a Table, it SHALL also list the
newest past imports into that Table that the person may see. The person SHALL
be able to open one to see the rows it wrote, each a link to its record, and
to undo it, without leaving the page. The Admin's import page SHALL show the
same list.

#### Scenario: Undo a wrong stock list on the app's own page

```gherkin
Given a pantry app whose page offers importing into its items
And the pantry holds 60 of "Rice"
And Asha, who cannot use the Admin, may add, change and delete the items
When Asha imports a file with 65 of "Rice" and 90 of "Dal", matched on the name
Then the page lists that import with 1 processed match and 1 added
When she opens it
Then it names "Rice" as changed and "Dal" as added
When she undoes it
Then the pantry holds 60 of "Rice" and no "Dal"
And the page says the import was reverted
And she is still on the app's page
```

### Requirement: The history shows only rows the viewer can read

An import in the history SHALL count and name only the rows the viewer can
read, and rows of their own import that are gone since. When it wrote others,
it SHALL say so without a count.

#### Scenario: Two people look at one import

```gherkin
Given a price list where Ben may read import records but only the rows he added
And Asha, who reads every row, imported changes to 1 of Ben's rows and 2 of her own
When Asha and Ben each open that import
Then Asha sees 3 rows changed
And Ben sees 1 row changed, named, and that it wrote others he can't see
```

### Requirement: Undo works only on an import the person may see

An undo, and its rehearsal, SHALL answer for an import the person may not see
as it does for one that does not exist.

#### Scenario: Someone else's import

- **WHEN** a person who may change and delete a Table's rows, but not read
  import records, asks to undo an import someone else ran, by its id
- **THEN** they are told there is no such import, and nothing changes

### Requirement: A row one import wrote twice is one row to undo

When one import changed the same row more than once, as two sheets of one
workbook can, its history SHALL show that row once, and undoing it SHALL put
back what the row held before the first change.

#### Scenario: Two sheets change the same price

- **WHEN** a price of 20 is changed to 25 by one sheet and to 30 by the next,
  in one import, and that import is undone
- **THEN** the price is 20 again, and nothing is called edited since

## MODIFIED Requirements

### Requirement: The history shows only imports the viewer may see

A person SHALL always see the imports they ran themselves into a Table they
may still use. Other people's imports SHALL be shown only to people allowed to
read import records. The history of all imports across Tables SHALL need that
permission too, and a person limited to their own records SHALL see only the
imports they ran.

#### Scenario: Someone without access

- **WHEN** a signed-in user with no permission to read import records asks for
  the import history across Tables
- **THEN** it is refused, and no file names, tables or counts are shown

#### Scenario: Someone limited to their own imports

- **WHEN** a user limited to their own records opens the history while
  someone else has also imported
- **THEN** only the imports that user ran are listed

#### Scenario: The person who ran it

- **WHEN** a person with no permission to read import records looks at a
  Table's past imports after they and someone else imported into it
- **THEN** their own import is listed, and nothing of the other one

### Requirement: Undoing twice changes nothing more

Undoing an import that has already been undone SHALL change nothing and say
so, and the history marks the import as undone. An import SHALL stay open to
undo while a row an undo tried was refused, or while rows edited since are all
that is left and nobody chose to undo them. A row already put back SHALL be
told apart from one edited since.

#### Scenario: A second undo

- **WHEN** the user undoes an import and then undoes it again
- **THEN** the second undo restores and removes nothing
- **AND** the history shows the import as undone

#### Scenario: A row could not be put back

- **WHEN** an undo puts back one row and is refused another, because another
  Table links to it
- **THEN** the refused row is named with the reason, and the import can be
  undone later for that row

#### Scenario: Every row was edited since

- **WHEN** every row an import changed has been edited since, and the user asks
  to undo it
- **THEN** the rows are named, and undoing them anyway is offered at once

### Requirement: Undo needs the permission the changes need

An undo SHALL be refused as a whole, with nothing changed, when the user may
not make one of the changes it would make: restoring a row needs permission to
edit it and every column it puts back, and removing an added row needs
permission to delete it. A row they can't read SHALL be refused the same way,
without naming it. A rehearsal is refused alike.

#### Scenario: Not allowed to delete

- **WHEN** a user who can edit but not delete rows tries to undo an import
  that added rows
- **THEN** the undo is refused and no row is changed

#### Scenario: A row that is not theirs

- **WHEN** a user who may change only their own rows tries to undo an import
  that changed one of theirs and one of someone else's
- **THEN** the undo is refused without naming the other row, and neither row
  is changed

#### Scenario: A row shared with them

- **WHEN** an import changed only rows shared with a person to edit, and that
  person may see the import
- **THEN** they can undo it
