## ADDED Requirements

### Requirement: Put back a tag just taken off

Taking a tag off SHALL ask nothing, and SHALL then say beside the tags what was taken off, with a way to put it back, for
each tag taken off, until the person leaves the page or the tag is on the row again. Putting it back SHALL be adding it: whoever may tag
the row may do it, and a refusal SHALL say why.

#### Scenario: A tag taken off by mistake

- **WHEN** the user takes "urgent" off a row and presses Undo
- **THEN** the row shows "urgent" again

### Requirement: Tell who changed a row's tags

A row's history SHALL say who added and who removed which tag, and when, to everyone who can open the row and to no one
else, whether or not its Table tracks changes. It SHALL be the same on an app's page and in the Admin. Only a change that
happened SHALL be told, once. These entries SHALL NOT hold back the row's deletion; they and the row's tags SHALL go with it.
A row opened through a view SHALL show its base row's history.

#### Scenario: Someone else sees who took a tag off

```gherkin
Given a Task that Priya tagged "urgent"
And a user who may only read Tasks
When Priya takes "urgent" off the Task
Then the Task's history tells the user that Priya added "urgent" and later removed it
```
