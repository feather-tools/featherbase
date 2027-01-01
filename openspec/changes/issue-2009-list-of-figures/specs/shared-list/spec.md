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

### Requirement: A list can be a grid

Where a list says so, the user SHALL be able to see it as a grid: one side down, such as stores, the other across, such
as categories, and in each box what its rows come to together. A rate in a box SHALL be worked out from its rows, never
from their rates, and the box's colour SHALL never be the only thing that says it.

#### Scenario: Each box says what its rows come to

```gherkin
Given a list of Jobs by yard and trade, with the hours planned and worked
  | Job             | Yard  | Trade  | Planned | Worked |
  | Paint the fence | North | Paint  | 10      | 5      |
  | Paint the door  | North | Paint  | 30      | 30     |
  | Fix the gate    | North | Repair | 20      | 20     |
  | Paint the shed  | South | Paint  | 40      | 38     |
When the user chooses the grid
Then "North" has 100% of "Repair" done, 88% of "Paint" and 92% of both
And "South" has nothing of "Repair", and 95% of "Paint" done
And all yards together have 100% of "Repair" done, 91% of "Paint" and 93% of both
```

### Requirement: A list too long to draw asks for fewer rows

A list MAY say how many rows it draws one by one at the most. With more than that it SHALL ask the user to narrow it down,
and SHALL still show them all as a grid.

#### Scenario: A list too long to draw asks for fewer

```gherkin
Given a list with more Jobs than it draws one by one
When the user opens the list
Then it asks the user to narrow it down
When the user searches for "gate"
Then "Fix the gate" is listed
And the grid shows every Job once the search is over
```
