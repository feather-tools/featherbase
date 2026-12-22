# Row Editing

## ADDED Requirements

### Requirement: A field waits for the field it needs

A field that needs another field filled first SHALL be greyed out, and cannot be changed, while
that field is empty, and SHALL be open as soon as it is filled. Emptying the needed field SHALL
empty the waiting one.

#### Scenario: The assignee waits for a project

```gherkin
Given a new task, whose assignee needs the project
Then the assignee is greyed out
When the user picks the project Garden
Then the assignee can be filled
When the user picks Asha as the assignee and empties the project
Then the assignee is empty and greyed out
```
