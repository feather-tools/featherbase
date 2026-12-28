# Comments and History

## ADDED Requirements

### Requirement: Read the history by day

A record's history SHALL be grouped by day, on the reader's own clock, each day under its date and each entry beside its time. The year is said only when it isn't the current one. Changes one person makes one after another in a day SHALL name them once.

#### Scenario: What happened on a certain day

```gherkin
Given Meena raised the store "Lakeside" on 30-Dec-2025, and changed its status and then its city on the day before today
When the user reads its history
Then the day before today is headed "Yesterday" and comes before "Tuesday, 30-Dec-2025"
And under "Yesterday" Meena is named once, above both changes, the city first
And each change has its time beside it, and no date
```

### Requirement: Choose how the history reads

The user SHALL be able to choose the order, whether the days are folded, and which side the times are on; it starts with the newest first and every day open, and the choice is remembered for the person. A folded day SHALL say what happened in it, and whether a question there still waits for an answer. Nothing being written is lost by any of these, and a link to a comment SHALL open the day it is in.

#### Scenario: Fold the days that are over

```gherkin
Given the store "Lakeside" has a question to Ravi from 30-Dec-2025, still open, and a change made today
When the user folds the days
Then today stays open
And "Tuesday, 30-Dec-2025" shows "1 question waiting" and not the question
And opening that day shows the question, and Ravi can still answer it
```

#### Scenario: The choice is remembered

```gherkin
Given the user chose to read the oldest first
When the user opens the history of another record
Then the oldest day comes first, and the box to write in is at the end
```

#### Scenario: A link into a folded day

```gherkin
Given the user keeps the days folded, and the store "Lakeside" has a comment "It jams" from 30-Dec-2025 and a change made today
When the user follows a link to "It jams"
Then "Tuesday, 30-Dec-2025" is open and shows "It jams"
```

### Requirement: Look at one kind of entry alone

The user SHALL be able to look at a history's questions, notes, decisions or changes alone. While anything is hidden the history SHALL say so, and it starts with everything again the next time it is opened.

#### Scenario: Only the questions

```gherkin
Given the store "Lakeside" has a comment "It jams" and a question "Since when?"
When the user looks at its questions alone
Then the history says it shows only questions, and "It jams" is not in it
When the user opens the history again
Then it shows everything
```

## MODIFIED Requirements

### Requirement: See a row's whole history in order

For a Table set up to keep change history, the user SHALL be able to see
its comments and its edits together, in the order they happened, newest first
or oldest first as the user chooses, with each edit showing what changed from
and to.

#### Scenario: A comment and an edit side by side

- **WHEN** a row's due date is changed and someone then comments on it
- **THEN** the timeline shows the comment, then the date change under it
- **AND** with the oldest first, the date change, then the comment

#### Scenario: A Table that keeps no history

- **WHEN** a row of a Table not set up to keep history is edited and
  commented on
- **THEN** its timeline shows the comment but no edits

#### Scenario: A date change reads as days

- **WHEN** a row's start date is moved from 23-Oct-2026 to 24-Oct-2026
- **THEN** the timeline shows the change as 23-Oct-2026 → 24-Oct-2026, with no time or zone

### Requirement: Read a change in words

A change to a record SHALL be read between its comments, with who made it and when: each changed column with its old and its new value, and a dash for an empty one. A person it names SHALL be named to everyone who reads it, and lead to their record only for someone who may open it. A long value SHALL show its first two lines, and the rest when asked for; an old and a new value fold apart.

#### Scenario: A change that names a person

```gherkin
Given the order "Racks" changed from Ravi to Dev
When Asha, who may not open people's records, reads its history
Then the change names Ravi and Dev, and neither name is a link
And for a System Manager both names are links
```

#### Scenario: A change to a long description

```gherkin
Given a store's short description changed to one of six lines, and then its city from "Kochi" to "Kollam"
When the user reads its history
Then the long description is folded to two lines and offers to show more
And showing more opens all of it, and it can be folded again
And the change of city reads "Kochi → Kollam", with nothing to open
```
