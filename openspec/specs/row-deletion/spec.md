# Row Deletion

## Purpose

Deleting a row of a person's own Table, or an app's, keeps it: it leaves every list, loses
nothing, and comes back. A row is removed outright only when it was just added, or by a
System Manager for good; then it is refused rather than silently allowed whenever something
else still depends on that row. The platform's own records end by their own rules.

## Requirements

### Requirement: A submitted row must be cancelled first

A row that has been submitted SHALL NOT be deleted directly; the user is
told to cancel it first.

#### Scenario: Attempt on a submitted row

- **WHEN** a user tries to delete a row that is submitted
- **THEN** the deletion is refused
- **AND** the user is told to cancel it before it can be deleted

### Requirement: A refusal changes nothing

Any refused deletion SHALL leave the row, and everything connected to it,
exactly as it was.

#### Scenario: Nothing moves after a refusal

- **WHEN** a deletion is refused because another row still links to it
- **THEN** the row and its data remain exactly as they were before the
  attempt

### Requirement: A late deletion of an app row is refused

If someone else has changed a row supplied by an installed app since the user opened it, deleting that row SHALL be refused rather than removing the newer version.

#### Scenario: Someone else changed the app row first

- **WHEN** the user tries to delete an installed app's row that another person changed after the user opened it
- **THEN** the deletion is refused
- **AND** the newer version remains unchanged

### Requirement: Nested rows and settings are deleted only through what holds them

A nested row — one line inside another row, such as an item on an order —
SHALL NOT be deleted on its own; it goes when its parent row drops it or is
deleted. A settings table's values SHALL NOT be deleted as if they were a
row.

#### Scenario: Delete one line of an order directly

- **WHEN** a user tries to delete a single line of an order on its own
- **THEN** the deletion is refused and the order keeps that line

#### Scenario: Delete a settings table's row

- **WHEN** a user tries to delete the one row of a settings table
- **THEN** the deletion is refused, naming the table

### Requirement: A row that decides who reaches what is removed, not kept

A row kept after a Delete still counts for what it says, so on a Table whose rows, or nested rows, decide who reaches what, a Delete SHALL remove the row as before: the access it gave ends, or the delete is refused while the row has a history. The screen SHALL ask first there, and SHALL NOT offer to undo it.

#### Scenario: A roster entry is deleted

- **WHEN** a System Manager deletes the roster entry that gives Dev the store "North"
- **THEN** the entry is gone, not kept, and Dev no longer reaches "North"

#### Scenario: A sheet with roster lines

- **WHEN** someone who may delete sheets, but may not write what decides access, deletes a sheet holding roster lines
- **THEN** it is refused, and the sheet and its lines stay as they were

### Requirement: A System Manager can delete a row permanently

A System Manager SHALL be able to delete a row permanently even when it has comments, history,
attachments or shares; those go with it. A reason and a typed confirmation are required. For
anyone else a Delete keeps such a row, and nothing of it is removed.

#### Scenario: A setup mistake removed

- **WHEN** a System Manager deletes the Business Unit "Test BU", which has history, giving the
  reason "Created by mistake during setup" and confirming
- **THEN** "Test BU" and its history are gone

#### Scenario: An editor still cannot

- **WHEN** a user who may delete Business Units, but is not a System Manager, deletes "Test BU"
- **THEN** "Test BU" is deleted and kept with its history, and can be restored; it is not removed

### Requirement: Rows that depend on it are shown first

Before a permanent delete, the System Manager SHALL see every row that still points at the rows
being deleted, grouped by table with counts and readable names, and choose either to delete them
too or to clear their link. Either way, no row is left pointing at a row that is gone.

#### Scenario: Stores of a deleted Business Unit

- **WHEN** a System Manager starts to delete "Test BU", and the stores "Store A" and "Store B"
  point at it
- **THEN** they see "Stores: 2 — Store A, Store B" before confirming
- **AND** choosing to delete them too removes all three, while choosing to clear the link keeps
  both stores with no Business Unit

### Requirement: A dependent row that can be neither removed nor unlinked holds the delete

When a dependent row can be neither deleted nor have its link cleared, such as a required link
from a platform table, the permanent delete SHALL wait, and the System Manager is shown those rows
with links to them.

#### Scenario: A required link from a protected table

- **WHEN** a platform row must point at "Test BU"
- **THEN** the delete cannot be confirmed, and that row is listed with a link to it

#### Scenario: Someone's access is limited to it

- **WHEN** a person's access is limited to "Test BU"
- **THEN** the delete cannot be confirmed until that limit is changed, so no one comes to see more
  than they did

### Requirement: Every permanently deleted row leaves a deletion record

Each row a permanent delete removes, those removed with it included, SHALL leave a record of who
deleted it, when, why, and what the row held.

#### Scenario: The record of a cascade

- **WHEN** a System Manager deletes "Test BU" together with its two stores
- **THEN** the audit log holds three deletion records, each with the reason and the row as it was

### Requirement: Many rows, or one import's rows, at once

A System Manager SHALL be able to delete permanently a selection of rows, or every row one import
added, with the same preview and confirmation.

#### Scenario: Clearing a rehearsal import

- **WHEN** a System Manager deletes permanently the rows a rehearsal import added
- **THEN** the preview lists those rows, and confirming removes them all

### Requirement: A permanent delete is all or nothing

A permanent delete SHALL remove everything it previewed, or, if any part fails, nothing at all.

#### Scenario: One dependent cannot go

- **WHEN** one of the stores being removed with "Test BU" refuses to be deleted
- **THEN** nothing is deleted, "Test BU" and both stores remain

### Requirement: Platform tables are never deleted permanently

Permanent deletion SHALL NOT be offered or allowed on the platform's own tables, a person's
sign-in records, settings tables, tables read from an outside database, tables of private work,
or rows locked by the instance's settings.

#### Scenario: A person record

- **WHEN** a System Manager tries to delete a person permanently
- **THEN** it is refused

### Requirement: Delete keeps the row

Deleting a row SHALL require permission to delete on its Table. On a person's own Tables and an app's Tables the row SHALL be kept: it leaves every list and picker, keeps its nested rows, history, comments, files and shares, and rows that link to it keep doing so. Nothing is asked first. It SHALL NOT be refused for what the row has gathered or for what links to it.

#### Scenario: A customer with history and an order

- **WHEN** a permitted user deletes the customer "Acme", which was edited, has two comments and is named on an order
- **THEN** "Acme" is no longer in the list of customers
- **AND** its comments and history are as they were, and the order still names "Acme"

#### Scenario: Nothing is asked

- **WHEN** a permitted user chooses Delete on a row
- **THEN** it is deleted at once, and they are told so with a way to undo it

### Requirement: A row removed outright is not one that others still link to

A row removed outright SHALL be refused while another row anywhere still refers to it, and the user SHALL be told which row is holding onto it. A plain Delete, which keeps the row, is not held by this.

#### Scenario: Blocked by a reference

- **WHEN** a row another row still refers to is to be removed outright
- **THEN** it is refused
- **AND** the user is told which row refers to it

### Requirement: A row removed outright keeps nobody's work from being lost

A row removed outright SHALL be refused while it has comments, change history, attachments or shares, so no one's work is lost with it. The refusal says what is holding it and how many of each. A plain Delete, which keeps the row and all of these, is not held by this.

#### Scenario: Removing outright a customer someone has commented on

- **WHEN** the customer "Acme", which has two comments, is to be removed outright
- **THEN** it is refused, saying it has 2 comments
- **AND** the customer and its comments remain exactly as they were

### Requirement: A refused removal offers to retire the row instead

When deleting one of the platform's own records, or removing a row outright, is refused because the row has comments, history, attachments or shares, or because another row links to it, the refusal SHALL offer to retire the row instead, wherever the Table allows retiring and the user may; where a Delete keeps the Table's rows, it SHALL say to delete the row instead. A refused delete of a grant SHALL instead say to untick it among the Table's grants on its settings.

#### Scenario: A person with history

- **WHEN** a System Manager tries to delete a person who has history
- **THEN** the deletion is refused, saying why
- **AND** the System Manager is offered to retire the person instead

#### Scenario: A grant with history

- **WHEN** a System Manager deletes a role's read grant on plants from its own row, and the grant has history
- **THEN** the deletion is refused, saying to take the right away among the Table's grants on its settings
- **AND** Retire is not offered

### Requirement: A deleted row comes back

A deleted row SHALL come back as it was, with everything it had. Whoever deleted it SHALL be able to bring it back, whatever else they may do, and so SHALL whoever may edit it. Right after deleting, the screen SHALL offer to undo it.

#### Scenario: Undo straight after

- **WHEN** a user deletes "Acme" and chooses Undo
- **THEN** "Acme" is in the list again, with its comments and history

#### Scenario: Someone who may delete but not edit

- **WHEN** Dev, who may delete customers but not edit them, deletes "Acme" and Arun deletes "Globex"
- **THEN** Dev can restore "Acme"
- **AND** Dev cannot restore "Globex"

### Requirement: A row just added is removed as if it had never been

Taking back a row that was just added, as an Undo of adding it and an undo of an import do, SHALL remove the row outright, so that its id is free again. It SHALL be refused once the row has anything a plain row may not lose, as the two requirements on links and on comments, history, attachments and shares say.

#### Scenario: Undo of adding a customer

- **WHEN** a user adds the customer "Hilltop" and undoes it
- **THEN** there is no "Hilltop", deleted or not, and a new customer can be called "Hilltop"

### Requirement: The platform's own records end as before

Deleting one of the platform's own records, such as a comment, a file, a tag or a person, SHALL work as it did: each Table's own rules say whether it is removed, refused or retired. Retire and Reactivate stay the words for those that are retired.

#### Scenario: A comment is deleted

- **WHEN** its writer deletes a comment on "Acme"
- **THEN** the comment is gone, and "Acme" is as it was
