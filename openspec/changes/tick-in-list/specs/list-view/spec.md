# List View

## ADDED Requirements

### Requirement: Tick a yes/no column in the list

Where a table's maker has marked a yes/no column, such as "Done", every row of the list SHALL show it as a tick, ticked only on rows where it is yes. One click SHALL change it and save at once, without opening or selecting the row.

#### Scenario: Complete a task and reopen it

```gherkin
Given the table "Task" whose "Done" column is marked to be ticked in the list
And the unfinished task "Buy milk" and the finished task "Send the invoice"
When the user ticks "Buy milk"
Then "Buy milk" is done, and still done when the list is opened again
When the user unticks "Buy milk"
Then "Buy milk" is no longer done
```

#### Scenario: Every task shows its tick

```gherkin
Given the table "Task" whose "Done" column is marked to be ticked in the list
And the finished task "Send the invoice", the unfinished task "Buy milk" and the task "Book the van" where "Done" was never set
When the user opens the list
Then every task shows a tick, and only "Send the invoice" is ticked
```

#### Scenario: Ticking leaves the row closed and unselected

```gherkin
Given the table "Task" whose "Done" column is marked to be ticked in the list
And the unfinished task "Buy milk"
When the user ticks "Buy milk"
Then the user is still on the list, with no task open and none selected
```

### Requirement: A tick the user may not change is greyed

Where the user may not change a row, or that column of it, its tick SHALL still show whether it is yes or no, but SHALL be greyed and not answer to a click.

#### Scenario: Only the user's own tasks can be ticked

```gherkin
Given the table "Task" whose "Done" column is marked to be ticked in the list
And the user may read every task but change only the ones they added
And the user's own task "Buy milk" and a colleague's task "Call the plumber"
When the user opens the list
Then the user can tick "Buy milk"
And the tick of "Call the plumber" is greyed
```

### Requirement: A refused tick goes back and says why

When a tick can't be saved, it SHALL go back to what it was, and the list SHALL say why and show the row as it now is. A change someone else made first is never overwritten.

#### Scenario: A colleague changed the task first

```gherkin
Given the table "Task" whose "Done" column is marked to be ticked in the list
And the user has the list open with the unfinished task "Call the plumber"
When a colleague renames it to "Call the plumber before noon" and the user then ticks it
Then the task is still unfinished, and the list says someone else changed it first
And the list shows "Call the plumber before noon"
```
