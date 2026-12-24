# Board, Calendar and Timeline Views

## Purpose

Beyond its plain list, a Table's rows can be seen as a kanban board, a
calendar or a timeline when its columns fit that shape — the same rows,
arranged for a different kind of work.

## Requirements

### Requirement: See rows as a board grouped by a choice

A table with a column whose value is one of a set of choices SHALL offer a
board view: one column per choice, cards for its rows, and dragging a card
into another column SHALL set that row's value to the column it landed in.

#### Scenario: Move a card between columns

- **WHEN** the user drags a "Deals" card from "Open" to "Won"
- **THEN** the card appears under "Won", and the deal's stage is now "Won"

### Requirement: See rows placed on a calendar

A table with a date column SHALL offer a calendar view showing each row on
the day its date falls on, and dragging a row's entry to another day SHALL
change that row's date to the day it was dropped on.

#### Scenario: Move an event to another day

- **WHEN** the user drags a task's calendar entry from the 3rd to the 5th
- **THEN** the task now shows on the 5th, and its date column reads the 5th

### Requirement: A calendar move keeps an event's length

Where an event has an end, moving it on the calendar SHALL change the end by
the same number of days as the start, keeping any time of day either holds.
The end is the column the page names, or, with none named, another date
column whose name says it is the end (end_date, ends_on, finish_date); any
other date SHALL stay as it is. Both dates SHALL be saved in one change; when
the server refuses it, neither SHALL move.

#### Scenario: An event keeps its length

- **WHEN** the user drags "Paint the shed", from the 21st to the 23rd, onto the 24th
- **THEN** it starts on the 24th and ends on the 26th

#### Scenario: A date that is not the end stays

- **WHEN** the user drags a bill dated the 3rd, with a warranty until next year, onto the 10th
- **THEN** the bill is dated the 10th, and its warranty still runs until next year

#### Scenario: A move whose end may not change

- **WHEN** the user may change a task's start but not its end, and drags it to another day
- **THEN** the server's words say why, and the task keeps both its dates

### Requirement: See rows as a timeline

A table with two date columns SHALL offer a timeline (Gantt) view, drawing
each row as a bar from its first date to its second; dragging a bar's end
SHALL change that row's second date to match, wherever the pointer lets go.

#### Scenario: Resize a bar

- **WHEN** the user drags the end of a task's bar three days later
- **THEN** the bar now reaches that day, and the task's end date moves with
  it

#### Scenario: Letting go outside the timeline

- **WHEN** the user drags the end of a bar three days later and lets go below the timeline
- **THEN** the task's end date is three days later, and the bar follows the pointer no more

### Requirement: A board can group by any of the table's choices

When a table has several columns whose value is one of a set of choices, the board SHALL let the user pick which one the columns follow, and each column SHALL show how many cards it holds. A card whose value is not one of the choices SHALL still be shown, in a column of its own.

#### Scenario: A card with no stage

- **WHEN** a deal has no stage set and the user opens the board grouped by stage
- **THEN** the deal appears in a column for deals without a stage, not missing from the board

### Requirement: Dropping a card where it started changes nothing

Dropping a card back where it came from SHALL NOT change or re-save the row.

#### Scenario: A card dropped back

- **WHEN** the user drags a card and drops it in the column it started in
- **THEN** the deal is left exactly as it was

### Requirement: A calendar pages by month

The calendar SHALL open on the current month and let the user move to the previous and next month, showing the rows whose dates fall in each.

#### Scenario: Next month

- **WHEN** the user moves to the next month
- **THEN** the calendar shows that month and the rows dated in it

### Requirement: A timeline draws only rows with both dates

The timeline SHALL draw a bar only for rows that have both dates, and dragging a bar's end SHALL never move the second date before the first.

#### Scenario: A row with only a start date

- **WHEN** a task has a start date and no end date
- **THEN** it has no bar on the timeline

#### Scenario: Dragging the end too far back

- **WHEN** the user drags a bar's end to before its start
- **THEN** the task's end date becomes its start date

### Requirement: A view that does not fit the table says so

When a table lacks what a view needs, a column of choices for the board, a date for the calendar or two dates for the timeline, the view SHALL say what is missing rather than show an empty page.

#### Scenario: A table with no date

- **WHEN** the user opens the calendar of a table with no date column
- **THEN** the page says the table has no date column

### Requirement: An app's page shows a board as the Admin does

An app's page SHALL be able to show the rows of any Table the person can read as a board, with the platform's own component, naming only the Table and, if it wants, the choice column to group by and filters on the rows. It SHALL declare nothing to do it. The cards it shows and the moves made there SHALL be the same as on the Admin's board.

#### Scenario: A card moved on an app's page shows moved in the Admin, and the other way round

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

### Requirement: An app's page shows a calendar and a timeline as the Admin does

An app's page SHALL be able to show the rows of any Table the person can read on a calendar and on a timeline, with the platform's own components, naming only the Table and, if it wants, the date columns and filters on the rows. It SHALL declare nothing to do it. What they show and the changes made there SHALL be the same as on the Admin's calendar and timeline.

#### Scenario: An event moved on an app's page shows moved in the Admin, and the other way round

```gherkin
Given a Job of the app "planner" that starts on the 3rd of this month
When a planner moves the Job to the 10th on the app's page
Then the Admin's calendar shows the Job on the 10th
When the planner moves the Job to the 12th in the Admin
Then the app's page shows the Job on the 12th
```

#### Scenario: A bar stretched on an app's page shows stretched in the Admin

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

### Requirement: A card or an event is picked up anywhere on it

A board's card and a calendar's event that the person may move SHALL be picked up by dragging from anywhere on it, its name included. A click on the name, or Enter while it has the focus, SHALL open the record. Another mouse button SHALL not pick it up. Letting go anywhere SHALL end the drag, and Escape SHALL cancel it: letting go then moves nothing and opens nothing.

#### Scenario: Dragging an event by its name

- **WHEN** the user presses an event's name and drags it to another day
- **THEN** the event moves to that day, and its record is not opened

#### Scenario: Letting go outside the view

- **WHEN** the user drags a card and lets go below the board
- **THEN** the card is where it was, and a later click in the board moves nothing

#### Scenario: Escape while dragging

- **WHEN** the user presses Escape while dragging an event, then lets go over another day
- **THEN** the event stays on its day, and its record is not opened

#### Scenario: Clicking the name

- **WHEN** the user clicks a card's or an event's name without moving it
- **THEN** its record opens and nothing is changed
