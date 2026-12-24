## ADDED Requirements

### Requirement: A package's page shows a board as the Admin does

A package's page SHALL be able to show the rows of any Table the person can read as a board, with the platform's own component, naming only the Table and, if it wants, the choice column to group by and filters on the rows. It SHALL declare nothing to do it. The cards it shows and the moves made there SHALL be the same as on the Admin's board.

#### Scenario: A card moved on a package's page shows moved in the Admin, and the other way round

```gherkin
Given a Job of the app "planner" in the stage "Open"
When a planner moves the Job to "Doing" on the app's page
Then the Admin's board shows the Job under "Doing"
When the planner moves the Job to "Done" in the Admin
Then the app's page shows the Job under "Done"
```

### Requirement: Only someone who may change a row can move its card

A card SHALL be draggable only when the server says the person may change its row's grouping column. A move SHALL be saved with the person's own rights. A refused move SHALL leave the card where it was and show the server's reason.

#### Scenario: Someone who may only read sees cards they can't move

```gherkin
Given a Job of the app "planner" in the stage "Open"
And a person who may read the app's Jobs but not change them
When that person opens the app's board
Then the Job is shown under "Open"
And its card can't be dragged
```
