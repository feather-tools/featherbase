## ADDED Requirements

### Requirement: An agent files a new Table in a group

An agent SHALL be able to say which group a Table it makes belongs to, so the Table is found beside that group's other Tables.

#### Scenario: An agent's new Table is listed in its group

```gherkin
Given an agent connected for a user who may build Tables
When the agent makes a Table "Reorder Line" in the group "Reorder"
Then "Reorder Line" is listed in the group "Reorder"
```
