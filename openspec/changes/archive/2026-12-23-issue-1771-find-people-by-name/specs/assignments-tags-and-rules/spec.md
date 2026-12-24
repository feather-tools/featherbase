# Assignments, Tags and Rules

## REMOVED Requirements

### Requirement: Assign someone by their email address

**Reason**: Anyone signed in finds a person by name or email address now (#1771), so assigning no longer depends on seeing people's addresses.
**Migration**: None. The next requirement replaces it.

## ADDED Requirements

### Requirement: Assign someone found by name

When assigning a row, the user SHALL choose the person by name or email address, whether or not they may read people's records. The row is then assigned to that person, and the list of who it's assigned to shows their name. A record merged into another, or someone switched off, is not found.

#### Scenario: Assign by name

```gherkin
Given a user who may assign Tasks but may not read people's records
When the user looks for "priya" in the assign box, chooses Priya and assigns
Then the Task is on Priya's own list of assignments
And the Task shows the user it is assigned to Priya by name
```
