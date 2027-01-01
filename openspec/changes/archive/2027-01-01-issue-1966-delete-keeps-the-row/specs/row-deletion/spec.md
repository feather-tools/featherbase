# Row Deletion

## REMOVED Requirements

### Requirement: Delete a row

**Reason**: Delete no longer asks first and no longer removes the row: see "Delete keeps the row".

**Migration**: None. Nothing outside this repository depends on it.

### Requirement: A row with comments, history, attachments or shares can't be deleted

**Reason**: It holds only for a row removed outright: see "A row removed outright keeps nobody's work from being lost".

**Migration**: None. Nothing outside this repository depends on it.

### Requirement: A refused delete offers to retire the row instead

**Reason**: A plain Delete is no longer refused for these: see "A refused removal offers to retire the row instead".

**Migration**: None. Nothing outside this repository depends on it.

### Requirement: A row still linked from elsewhere can't be deleted

**Reason**: It holds only for a row removed outright: see "A row removed outright is not one that others still link to".

**Migration**: None. Nothing outside this repository depends on it.

## ADDED Requirements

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
