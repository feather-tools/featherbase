# List View

## ADDED Requirements

### Requirement: Pick a choice column's value in the list

Every choice column a list shows, such as a task's "Status", SHALL let the user pick its value straight from the list, from the column's own choices in their order, and SHALL save it at once, without opening or selecting the row. A choice column that is not required SHALL also let the user clear it there.

#### Scenario: Move a task along

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the task "Buy milk" that is Open
When the user picks WIP for "Buy milk" in the list
Then "Buy milk" is WIP, and still WIP when the list is opened again
And the user is still on the list, with no task open and none selected
```

#### Scenario: Clear a status that is not required

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the task "Buy milk" that is Waiting
When the user clears the status of "Buy milk" in the list
Then "Buy milk" has no status
```

### Requirement: A choice the user may not change reads as plain text

Where the user may not change a row, or that column of it, the cell SHALL show its value as it does today and offer nothing to pick. A status that a Workflow moves SHALL stay plain text too, since only the Workflow's actions change it.

#### Scenario: Only the user's own tasks can be moved

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the user may read every task but change only the ones they added
And the user's own task "Buy milk" and a colleague's task "Call the plumber"
When the user opens the list
Then the user can pick the status of "Buy milk"
And the status of "Call the plumber" is plain text
```

#### Scenario: A Workflow moves the status

```gherkin
Given the table "Task" with a choice column "Status" moved by an active Workflow
And the task "Buy milk" that is Open
When the user opens the list
Then the status of "Buy milk" is plain text
```

### Requirement: A refused choice goes back and says why

When a picked value can't be saved, the cell SHALL go back to what it was, and the list SHALL say why, naming the row, and show the row as it now is. A change someone else made first is never overwritten.

#### Scenario: A colleague changed the task before the user moved it

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the user has the list open with the Open task "Call the plumber"
When a colleague renames it to "Call the plumber before noon" and the user then picks Done for it
Then the task is still Open, and the list says someone else changed it first
And the list shows "Call the plumber before noon"
```
