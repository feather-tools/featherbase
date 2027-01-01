# row-retirement Specification

## REMOVED Requirements

### Requirement: Retire a row with a reason

**Reason**: No reason is required any more: see "A row is taken out of use, with or without a reason".

**Migration**: None. A tool that gives a reason still has it kept.

## MODIFIED Requirements

### Requirement: Retired rows are not offered

Lists, pickers and the choices offered for a Reference SHALL leave retired rows out, and a
list's count SHALL count only the rows it shows. A row that already refers to a retired row
keeps it and still shows it.

#### Scenario: The list leaves the retired plant out

```gherkin
Given a table of plants holds "Riverside" and "Sample plant"
And "Sample plant" is deleted
When the user opens the list of plants
Then the list shows "Riverside" and not "Sample plant"
```

#### Scenario: A picker does not offer the retired plant

- **WHEN** an order points at "Sample plant", "Sample plant" is retired, and the user picks a plant
  for a new order
- **THEN** "Riverside" is offered and "Sample plant" is not
- **AND** the first order still shows "Sample plant"

### Requirement: Show retired rows on request

A list SHALL show retired rows again when the user asks, each marked: Deleted on a person's own Tables and an app's Tables.

#### Scenario: Retired plants shown again

```gherkin
Given a table of plants holds "Riverside" and "Sample plant"
And "Sample plant" is deleted
When the user opens the list of plants and asks to see deleted rows
Then the list shows "Riverside" and "Sample plant"
And only "Sample plant" is marked as deleted
```

### Requirement: Reactivate a retired row

A user SHALL be able to reactivate a retired row, which puts it back in use: it is offered in
lists and pickers again and no longer shows as retired. On a person's own Tables and an app's Tables the screens call this Restore. Only a row in use can be retired, and
only a retired row reactivated.

#### Scenario: The plant is back in use

```gherkin
Given a table of plants holds "Riverside" and "Sample plant"
And "Sample plant" is deleted
When the user restores "Sample plant"
Then the list of plants shows "Riverside" and "Sample plant"
```

### Requirement: Reactivating needs the right to edit

Reactivating a row SHALL need the same right as editing it. Where a Delete keeps the row, whoever deleted it may also bring it back.

#### Scenario: A reader who may not edit

- **WHEN** Meena, who may only read plants, tries to reactivate "Sample plant", which Priya retired
- **THEN** it is refused and "Sample plant" stays retired

### Requirement: Retiring and reactivating work on any app's page

An app's page SHALL be able to show that a record is deleted as the Admin does: by whom and when, with a way to delete it, which asks nothing and offers to undo it, and a way to restore it. The app SHALL declare nothing for it. What is done on the app's page SHALL
show in the Admin and in the record's history, and the other way round.

#### Scenario: A task is retired on its app's page and reactivated in the Admin

```gherkin
Given an app whose page shows whether a task is deleted
When the user deletes the task on the app's page
Then the app's page shows the task is deleted
And the Admin's form for the task shows it is deleted
When the user restores the task in the Admin
Then the app's page shows the task in use
And the task's history shows that it was deleted, then restored
```

#### Scenario: A task is retired in the Admin and reactivated on its app's page

```gherkin
Given an app whose page shows whether a task is deleted
And the task is deleted in the Admin
When the user restores the task on the app's page
Then the Admin's form for the task shows it in use
And the task's history shows that it was deleted, then restored
```

## ADDED Requirements

### Requirement: A row is taken out of use, with or without a reason

A user SHALL be able to take a row out of use and keep it. On a person's own Tables and an app's Tables that is what Delete does, and the screens say Deleted; on the platform's own records it is Retire. A reason MAY be given and is kept with it; none is required.

#### Scenario: A sample plant is retired

```gherkin
Given a table of plants holds "Riverside" and "Sample plant"
When the user deletes "Sample plant"
Then "Sample plant" shows it is deleted, and by whom
```

#### Scenario: A reason given by a tool is kept

- **WHEN** a tool retires "Sample plant" because "Not a real location"
- **THEN** "Sample plant" shows that reason
