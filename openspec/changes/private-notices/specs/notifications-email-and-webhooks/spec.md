## ADDED Requirements

### Requirement: Only you read your notices

A notice SHALL be there only for the person it is for. No role is an exception: to anyone else, the Administrator included, another person's notice SHALL answer as one that does not exist. The record of what an app's job did SHALL say whom it told, not what.

#### Scenario: An administrator looks for Ravi's notices

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a System Manager and the Administrator list, count, export and open the notices
Then neither finds Ravi's notice
And opening it by its id answers as an id that was never there
And Ravi's own unread count is 1
```

#### Scenario: An assistant with an administrator's access

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a System Manager's assistant asks for the notices
Then it is given none of Ravi's
```
