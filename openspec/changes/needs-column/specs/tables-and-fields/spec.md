# Tables and Fields

## ADDED Requirements

### Requirement: A column can need another column filled first

A column SHALL be able to name another column of its Table that must be filled before it can hold
a value. A save that gives the column a value while the needed column is empty SHALL be refused,
with a message on the column naming the needed column. A save that empties the needed column
SHALL empty the column with it, and so SHALL any save of a row that holds a value the needed
column no longer allows.

#### Scenario: Assigning a personal task is refused

```gherkin
Given a task table whose assignee needs the project
When the user saves a task with no project, assigned to Asha
Then the save is refused with "Pick a project first" on the assignee
```

#### Scenario: Moving a task out of its project clears its assignee

```gherkin
Given a task table whose assignee needs the project
And a task in the project Garden, assigned to Asha
When the user empties the task's project
Then the task is saved with no project and no assignee
```

#### Scenario: A personal task keeps no old assignee

```gherkin
Given a task table whose assignee needs the project
And a personal task that was assigned to Asha before the assignee needed the project
When the user changes the task's title
Then the task is saved with the new title and no assignee
```

### Requirement: A column's needed column is checked when it is declared

Installing or checking an app SHALL refuse a column that needs a column its Table does not have,
needs itself, or is required.

#### Scenario: A column that needs a missing column

```gherkin
Given a task table whose assignee is declared to need a column named "team"
And the task table has no such column
When the table is saved
Then it is refused, naming the assignee and "team"
```
