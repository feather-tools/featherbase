# shared-list Specification

## ADDED Requirements

### Requirement: Figures have totals

A list of figures SHALL show the totals of each group beside its name, and can end with the totals of every row shown.
A rate, such as the share of a target that was met, SHALL be worked out from the rows together, never from their rates.

#### Scenario: Each yard and the whole list have totals

```gherkin
Given a list of Jobs by yard, with the hours planned and worked
  | Job             | Yard  | Planned | Worked |
  | Paint the fence | North | 10      | 5      |
  | Fix the gate    | North | 30      | 30     |
  | Sweep the yard  | South | 60      | 30     |
When the user opens the list
Then "North" has 40 hours planned, 35 worked and 88% done
And "South" has 60 hours planned, 30 worked and 50% done
And the whole list has 100 hours planned, 65 worked and 65% done
```

#### Scenario: Totals follow a search

```gherkin
Given the same Jobs, of which the whole list has 100 hours planned
When the user searches for "gate"
Then "North" and the whole list both have 30 hours planned
```

### Requirement: Columns can share a heading

Columns next to each other that belong together SHALL be able to have one heading over them. The user SHALL be able to
tell alike columns apart by it, also when choosing what to sort by.

#### Scenario: Sort by one of two alike columns

```gherkin
Given a list of Jobs with "Planned" and "Worked" under "Hours", and again under "Cost"
When the user sorts by "Planned" under "Cost"
Then the Jobs are in the order of their planned cost
And the list says that it is sorted by "Cost: Planned"
```
