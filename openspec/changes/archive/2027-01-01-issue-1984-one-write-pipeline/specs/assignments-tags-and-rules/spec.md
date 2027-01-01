# Assignments, Tags and Rules

## ADDED Requirements

### Requirement: The person a rule records is written as a save

When an assignment rule records the person it picked in the row, the Table's own checks SHALL run as on any save. A check that refuses SHALL leave that field empty, and the row SHALL still be assigned to the person.

#### Scenario: A script refuses the person the rule picked

```gherkin
Given a rule that assigns new tickets to Priya and records her in the ticket's agent field
And a script on tickets that refuses a ticket whose agent is Priya
When a new ticket is created
Then the ticket's agent field is empty
And the ticket is assigned to Priya
```
