## ADDED Requirements

### Requirement: A package's page shows a calendar and a timeline as the Admin does

A package's page SHALL be able to show the rows of any Table the person can read on a calendar and on a timeline, with the platform's own components, naming only the Table and, if it wants, the date columns and filters on the rows. It SHALL declare nothing to do it. What they show and the changes made there SHALL be the same as on the Admin's calendar and timeline.

#### Scenario: An event moved on a package's page shows moved in the Admin, and the other way round

```gherkin
Given a Job of the app "planner" that starts on the 3rd of this month
When a planner moves the Job to the 10th on the app's page
Then the Admin's calendar shows the Job on the 10th
When the planner moves the Job to the 12th in the Admin
Then the app's page shows the Job on the 12th
```

#### Scenario: A bar stretched on a package's page shows stretched in the Admin

```gherkin
Given a Job of the app "planner" from the 3rd to the 5th of this month
When a planner stretches the Job's bar to end on the 8th on the app's page
Then the Admin's timeline shows the Job from the 3rd to the 8th
```

### Requirement: Only someone who may change a row's date can move its event or stretch its bar

An event or a bar SHALL be draggable only when the server says the person may change that date. A change SHALL be saved with the person's own rights, and a refused change SHALL go back and show the server's reason.

#### Scenario: Someone who may only read can't move an event

```gherkin
Given a Job of the app "planner" that starts on the 3rd of this month
And a person who may read the app's Jobs but not change them
When that person opens the app's calendar
Then the Job is shown on the 3rd
And its event can't be dragged
```
