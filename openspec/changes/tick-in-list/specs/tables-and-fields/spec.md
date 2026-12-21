# Tables and Fields

## ADDED Requirements

### Requirement: Choose which yes/no columns are ticked in the list

Whoever defines a table SHALL be able to mark a yes/no column to be ticked straight from the list. A column not marked reads Yes or No there as before, and marking any other kind of column SHALL be refused, naming the column.

#### Scenario: A due date cannot be ticked

```gherkin
Given a table "Task" with a yes/no column "Done" and a date column "Due"
When the user marks "Due" to be ticked in the list
Then it is refused, naming "Due"
When the user marks "Done" to be ticked in the list
Then it is saved
```

#### Scenario: An installed app starts ticking its tasks

```gherkin
Given an installed app whose "Done" column is not marked, holding the task "Buy milk"
When a new version of the app marks "Done" to be ticked in the list
Then the column is marked
And "Buy milk" is exactly as it was
```
