# Access Explanation

## ADDED Requirements

### Requirement: The page says which columns make a row someone's own

Where a person reaches only their own rows of a table, and rows that name them count as their own, the page SHALL name the columns that count.

#### Scenario: Errands that name the person

```gherkin
Given members reach only the errands they created or are named in under "Assigned to"
When a member opens the page of what they can see
Then "Errands" is listed as limited to their own rows, counting "Assigned to"
```
