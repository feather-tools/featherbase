# starred-records Specification

## Purpose
A star marks a record the user means to work on. Starred records from every table come together on one page, in the order the user chooses.

## Requirements

### Requirement: Star any record

The user SHALL be able to star any record they can open, from its page or from its row in a list, and take the star off again.

#### Scenario: Star a task

```gherkin
Given the task "Call the electrician"
When the user stars it
Then "Call the electrician" is among the user's starred records
```

#### Scenario: Take the star off

```gherkin
Given the user has starred the task "Call the electrician"
When the user takes the star off
Then the user has no starred records
```

#### Scenario: Star a task from its row

```gherkin
Given the task "Call the electrician" in the list of tasks
When the user stars it from its row
Then its row and its own page both show it as starred
```

### Requirement: Starring a row does not move it

A list SHALL keep its order when the user stars a row in it, unless the user has chosen Starred First for that list.

#### Scenario: A starred row stays where it was

```gherkin
Given a list of tasks with "Call the electrician" second
When the user stars "Call the electrician"
Then it is still second in the list
```

### Requirement: Show only the starred rows

The user SHALL be able to narrow any table's list to the rows they starred, and see how many there are. A link to that list shows each person their own starred rows.

#### Scenario: Show only the starred tasks

```gherkin
Given a list of tasks where the user has starred only "Call the electrician"
When the user narrows the list to starred rows
Then the list shows only "Call the electrician"
And the list says that 1 row is starred
```

### Requirement: One page holds every starred record

The user SHALL see their starred records from every table on one page. Each one opens its record, and shows its table and its status.

#### Scenario: A task and a store on one page

```gherkin
Given the user has starred the task "Call the electrician", whose status is Open
And the user has starred the store "Anna Nagar"
When the user opens their starred records
Then both are listed, each with its table
And "Call the electrician" shows its status, Open
```

### Requirement: The user decides the order

A newly starred record SHALL go to the top. The user SHALL be able to move any record to another place, and it stays there.

#### Scenario: The newest star is on top

```gherkin
Given the user has starred the task "Order the paint"
When the user stars "Call the electrician"
Then "Call the electrician" is above "Order the paint"
```

#### Scenario: Move a task to the bottom

```gherkin
Given the user's starred records are "Call the electrician", "Order the paint" and "Book the van", in that order
When the user moves "Call the electrician" to the bottom
Then the order is "Order the paint", "Book the van", "Call the electrician"
```

### Requirement: A finished record steps aside

A starred record that is finished SHALL move by itself out of the list and into a separate finished group. A record is finished when its status says so, for example Done or Closed, when its own done box is ticked, or when it is retired. If it is reopened, it returns to its place.

#### Scenario: A task is done

```gherkin
Given the user has starred the task "Call the electrician"
When its status changes to Done
Then "Call the electrician" is in the finished group and no longer in the list
```

#### Scenario: A task is ticked off

```gherkin
Given the user has starred the errand "Call the electrician", which has a done box and no status
When its done box is ticked
Then "Call the electrician" is in the finished group and no longer in the list
```

#### Scenario: A finished task is reopened

```gherkin
Given the user's starred task "Call the electrician" was above "Order the paint" and is now Done
When its status changes back to Open
Then "Call the electrician" is above "Order the paint" again
```

#### Scenario: A store has no status

```gherkin
Given the user has starred the store "Anna Nagar", which has no status
When the user opens their starred records
Then "Anna Nagar" is in the list, not in the finished group
```

#### Scenario: A store is retired

```gherkin
Given the user has starred the store "Anna Nagar", which has no status
When the store is retired
Then "Anna Nagar" is in the finished group and no longer in the list
```

### Requirement: Clear the stars of finished records

The user SHALL be able to take the star off every finished record at once. Records still in the list keep theirs.

#### Scenario: Clear the finished group

```gherkin
Given the user has starred "Call the electrician", which is Done, and "Order the paint", which is Open
When the user clears the finished stars
Then only "Order the paint" is still starred
```

### Requirement: Starred records are one step away

The user SHALL reach their starred records from the sidebar of every page, with the number still to do. Finished ones are neither counted nor listed there. With nothing starred, the sidebar does not mention stars.

#### Scenario: Only what is still to do is counted

```gherkin
Given the user has starred "Call the electrician", which is Done, and "Order the paint", which is Open
When the user looks at the sidebar
Then it says 1 record is starred
```

#### Scenario: Nothing starred

```gherkin
Given the user has starred nothing
When the user looks at the sidebar
Then it does not mention stars
```

### Requirement: The sidebar remembers whether starred records are unfolded

The user's starred records SHALL start folded in the sidebar. Once the user unfolds them, they stay unfolded for that user.

#### Scenario: Unfolded stays unfolded

```gherkin
Given the user has starred the task "Call the electrician"
And has unfolded the starred records in the sidebar
When the user signs out and signs in again
Then "Call the electrician" is listed in the sidebar
```

### Requirement: Stars are private

A star SHALL be private to the person who made it. The one exception is someone allowed to view Featherbase as that person, who sees what they see.

#### Scenario: A colleague sees no star

```gherkin
Given a colleague has starred the task "Call the electrician"
When the user opens their starred records
Then the user has no starred records
```

### Requirement: A star never opens a closed record

A starred record the user may no longer open SHALL NOT be shown, not even its name or that it is there. The star returns if the user may open the record again.

#### Scenario: Access to tasks is taken away

```gherkin
Given the user has starred the task "Call the electrician"
When the user may no longer read tasks
Then the user has no starred records
```

#### Scenario: Access comes back

```gherkin
Given the user's starred task "Call the electrician" is closed to them
When the user may read tasks again
Then "Call the electrician" is among the user's starred records
```

### Requirement: A closed record can't be starred

The user SHALL be refused when they star a record they may not open, in words that do not say whether it exists.

#### Scenario: Star a task the user can't open

```gherkin
Given a task "Call the electrician" that the user may not open
When the user tries to star it, and then a task that does not exist
Then both are refused in the same words
```

### Requirement: A star stays with its record

A starred record that is renamed SHALL keep its star and its place. A deleted record's star goes with it, so a later record with the same name starts without one.

#### Scenario: A task gets a new number

```gherkin
Given the user has starred the task "Call the electrician", numbered T-1
When its number changes to T-100
Then T-100 is among the user's starred records, in the same place
```

#### Scenario: A deleted task's number is used again

```gherkin
Given the user has starred the task "Call the electrician", numbered T-1
When it is deleted and a new task is numbered T-1
Then the user has no starred records
```

### Requirement: An app's page stars its own records

An app's page SHALL be able to show the user's star on its records with the platform's own component, and declare nothing to do it. It is the same star as in the Admin, and changing it there changes the sidebar of the same page at once.

#### Scenario: Star a ticket in Tickets

```gherkin
Given the ticket "Freezer alarm" in the user's list in Tickets
When the user stars it there
Then the ticket's row and its page in Tickets both show it as starred
And "Freezer alarm" is among the user's starred records
```

### Requirement: A starred record opens where the user can use it

On an app's page a starred record SHALL open inside that app, for everyone who may read it. Elsewhere it SHALL open on its app's own page, for a System Manager too. Where the app has no page for it, it opens in the Admin for a user who can use the Admin, and its name SHALL be plain text for one who can't.

#### Scenario: Someone without the Admin opens a starred ticket

```gherkin
Given the user can't use the Admin
And has starred the ticket "Freezer alarm" and the errand "Call the electrician", whose table has no page of its own
When the user opens their starred records
Then "Freezer alarm" leads to its page in Tickets
And "Call the electrician" is plain text
```

#### Scenario: A System Manager opens a starred ticket

```gherkin
Given a System Manager has starred the ticket "Freezer alarm" and the errand "Call the electrician", whose table has no page of its own
When they open their starred records
Then "Freezer alarm" leads to its page in Tickets
And "Call the electrician" leads to its page in the Admin
```

#### Scenario: Open a starred errand while in an app

```gherkin
Given the user can't use the Admin
And has starred the errand "Call the electrician", whose table has no page of its own
When the user opens it from the sidebar of an app
Then the errand is shown, still in that app
```

### Requirement: A slow outside source holds back only its own stars

When a starred record's outside data source is slow to answer, the user's other stars SHALL show without it. The slow source's own SHALL show when it answers, and the page of starred records says that more are still loading. Until then nothing says whether those records are open to the user.

#### Scenario: A store's source is slow

- **WHEN** the user has starred the task "Call the electrician" and a store from an outside source that takes a long time to answer
- **THEN** "Call the electrician" is listed after a short wait, and the store joins it when the source answers

### Requirement: Stars that can't be read say so

When the user's stars could not be read, each star SHALL say so, and pressing it SHALL ask for them again.

#### Scenario: The server is out of reach for a moment

- **WHEN** the stars could not be read, and the user presses the star beside a record
- **THEN** the stars are read again, and each shows whether its record is starred

### Requirement: Every app's list has the star

The shared list SHALL show the user's own star on every row of a Table, in every app, with nothing for the app to set up.

#### Scenario: Star a Job in an app that sets nothing up

```gherkin
Given the app "planner", which only names its Table of Jobs, with "Paint the fence" and "Fix the gate"
When the user stars "Fix the gate" in its list
Then "Fix the gate" is among the user's starred records
And the list keeps its order, and no Job is opened by it
And the Job opened beside the list shows it too
```

### Requirement: The starred rows can come first

The user SHALL be able to have the rows they starred before the others in a list. Each part SHALL keep the list's order or the sort chosen, and in a grouped list this SHALL hold in each group. The choice SHALL be the user's own, for that list, and remembered.

#### Scenario: Put one Job on the top

```gherkin
Given the user has starred "Sweep the yard", the last of three Jobs in the list
When the user chooses "Starred First" from the Sort menu
Then "Sweep the yard" is the first, and the others keep their order
And it is still so when the user opens the list again
```

#### Scenario: The top is each person's own

```gherkin
Given Asha has starred "Sweep the yard" and has chosen "Starred First"
When Ravi opens the same list
Then Ravi's list has its ordinary order, and no star
```

#### Scenario: Starred first within a sort

```gherkin
Given the user has starred "Sweep the yard" and "Fix the gate", and has chosen "Starred First"
When the user sorts the Jobs by "Title"
Then the order is "Fix the gate", "Sweep the yard", "Paint the fence"
```
