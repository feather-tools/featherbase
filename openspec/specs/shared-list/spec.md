# shared-list Specification

## Purpose
One list for every Table and every app: rows in a table, on a board or as cards, in groups, with a record open beside
them. The user learns it once, and an improvement to it reaches every screen that shows a list.

## Requirements

### Requirement: Any Table gets a list with nothing declared

A page SHALL show any Table the user may read by naming it. The list SHALL start as a plain table without groups, and
SHALL offer to group by the Table's choices, links and yes/no columns.

#### Scenario: A page names a Table and gets its list

```gherkin
Given the app "planner" with the Jobs "Paint the fence" and "Fix the gate"
When the user opens a page that only names the Table
Then the list shows both Jobs in a table without groups
And it offers to group them by "Stage"
```

### Requirement: Rows come in groups with their counts

The user SHALL be able to group a list, and each group SHALL say how many rows it has.

#### Scenario: Group the Jobs by stage

```gherkin
Given two Jobs in the stage "Open" and one in "Done"
When the user groups the list by "Stage"
Then the group "Open" has 2 Jobs and the group "Done" has 1
And the list says which Jobs are in each
```

### Requirement: A record opens beside its list

Opening a record SHALL keep the list in view beside it, and opening it twice in a row SHALL give it the whole page. The
arrow keys SHALL step to the next record and Escape SHALL go back one step. Once the open record leaves the list the next
one SHALL open, unless the page says that it closes.

#### Scenario: Look through the Jobs from the keyboard

```gherkin
Given the Jobs "Paint the fence" and "Fix the gate" in a list
When the user clicks "Paint the fence"
Then it opens beside the list
When the user presses the down arrow
Then "Fix the gate" is open beside the list
When the user clicks "Fix the gate" twice
Then it has the whole page
When the user presses Escape twice
Then it is first beside the list again, and then closed
```

#### Scenario: The next record opens when the open one leaves

```gherkin
Given a list of open Jobs with "Paint the fence" open beside it and "Fix the gate" after it
When "Paint the fence" is done and leaves the list
Then "Fix the gate" is open beside the list
```

#### Scenario: A page has the record close when it leaves the list

```gherkin
Given a page that has a record close once it leaves the list
And its list of open Jobs with "Paint the fence" open beside it and "Fix the gate" after it
When "Paint the fence" is done and leaves the list
Then nothing is open beside the list
And the keyboard is back on the list
```

#### Scenario: A half-written comment is not lost when its Job leaves the list

```gherkin
Given a list of open Jobs with "Paint the fence" open beside it
And the user has begun a comment on it
When "Paint the fence" is done and leaves the list
Then it is still open, with what the user wrote
```

#### Scenario: A link to a Job that the list leaves out

```gherkin
Given a list of open Jobs, and "Fix the gate" is done
When the user opens a link to "Fix the gate" on that list
Then "Fix the gate" is open beside the list
And a link to a Job that does not exist says it is not here
```

### Requirement: The right side says what a record is

For a Table that declares nothing of its own, the right side SHALL show the record's number, its title, its fields one
under the other, and then its comments. A linked record SHALL be a link, or plain words where the user may not open it.

#### Scenario: Read a Job beside the list

```gherkin
Given the Job "Paint the fence" in the stage "Open"
When the user opens it beside the list
Then the right side shows its number, its title and "Stage" with "Open"
And below them the user can write a comment
```

### Requirement: Cards keep the list narrow and the record wide

In the cards layout, the list SHALL become a narrow column of cards beside the open record.

#### Scenario: Read the Jobs as cards

```gherkin
Given the Jobs "Paint the fence" and "Fix the gate" in a list
When the user chooses cards
Then the first Job is open, with every Job as a card beside it
When the user clicks the card "Fix the gate"
Then "Fix the gate" is open beside the cards
```

### Requirement: Change a value in the row, and undo it

The user SHALL be able to change a choice, a person or a yes/no in the list itself, where they may change the record,
and to undo the change they just made. An undo SHALL NOT take back what someone else has written since.

#### Scenario: Change a stage and undo it

```gherkin
Given the Job "Paint the fence" in the stage "Open"
When the user changes its stage to "Doing" in the row
Then the Job is in the stage "Doing"
When the user undoes it
Then the Job is in the stage "Open"
```

#### Scenario: Someone else has changed it since

```gherkin
Given the user changed the stage of "Paint the fence" from "Open" to "Doing" in the row
And someone else has since changed it to "Done"
When the user undoes their change
Then the Job is still in the stage "Done"
And the user is told it was changed since
```

### Requirement: A drop on the board is an ordinary save

Dropping a card on another column SHALL give the record that column's value, by the same rules as editing it. An app
SHALL be able to ask the user something before the drop is saved.

#### Scenario: A user who may not change a Job can't move its card

```gherkin
Given a user who may read the Jobs but not change them
When that user opens the board of Jobs
Then the card "Paint the fence" can't be picked up
```

#### Scenario: The app asks before it saves

```gherkin
Given a board of Jobs on a page that asks "Is it paid?" before a Job is done
When the user drops "Paint the fence" on "Done"
Then the Job is still in the stage "Open" while the question stands
When the user answers yes
Then the Job is in the stage "Done"
```

### Requirement: Search as you type

The user SHALL be able to narrow the list by typing words, which may be anywhere in what the list shows of a record.

#### Scenario: Find a Job by two words

```gherkin
Given the Jobs "Paint the fence", "Paint the gate" and "Fix the gate"
When the user searches for "gate paint"
Then only "Paint the gate" is listed
```

### Requirement: Pick a range of rows

Where a page offers something to do with several rows, the user SHALL be able to pick a range with two clicks.

#### Scenario: Pick three Jobs with two clicks

```gherkin
Given a list of four Jobs on a page that acts on picked Jobs
When the user picks the first Job, and the third while holding Shift
Then three Jobs are picked
```

### Requirement: Cards can be picked and sorted like the table

Cards SHALL offer what the table's headings do: on a page that acts on several rows a box on each card, with the same
range and the same bar. The sort SHALL be the same choice in both.

#### Scenario: Pick and sort the Jobs as cards

```gherkin
Given four Jobs as cards, one of them open, on a page that acts on picked Jobs
When the user picks the first card, and the third while holding Shift
Then three Jobs are picked, and "One" is still open
When the user lets go of them and sorts the cards by "Title"
Then the cards are in the order of their titles, also the next time
```

### Requirement: No action on picked rows is lost for want of room

While rows are picked, how many they are and the way to let go of them SHALL always be whole. Actions that do not fit
SHALL be in one menu, "More", in their own order, and SHALL do there what they do in the line.

#### Scenario: Act on picked Jobs where there is little room

```gherkin
Given a list of Jobs on a page that can "Finish", "Move To" and "Delete" picked Jobs, with room for "Finish"
When the user picks a Job
Then the line shows "1 selected", "Finish" and "More"
When the user opens "More" with the keyboard
Then it offers "Move To" and "Delete"
When the user chooses "Move To"
Then the page's own list of places opens
When there is room for all three
Then the line shows them, without "More"
```

### Requirement: A list may have no record beside it

A page SHALL be able to show rows whose records do not open there: a click on a row SHALL open nothing, while the links
in it, the search, the sorting and the groups work as in any list. For rows whose Table the user may not read, the list
SHALL ask the server nothing about that Table.

#### Scenario: Rows that open nothing

```gherkin
Given a page that lists the Jobs "Paint the fence" and "Fix the gate" to a user who may not read Jobs
When the user clicks "Fix the gate"
Then nothing opens beside the list or in its place
When the user sorts the list by "Title"
Then "Fix the gate" is first
And the server was asked nothing about Jobs
```

### Requirement: How a list opens is settled in one order

A list SHALL open the way this user last left it. What they have not chosen SHALL follow the site's default for that
page, then the app's own start, then the plain start. A changed default SHALL reach everyone who has not chosen, and
the user SHALL be able to go back to it. The list SHALL be there without waiting for these answers, and an answer that
comes after the user has begun on the page SHALL wait for the next time.

#### Scenario: The site's default reaches whoever has not chosen

```gherkin
Given a page of Jobs whose app starts it as a table grouped by "Stage"
And Asha chose the board there, and Bala chose nothing
When a System Manager makes cards the site's default for that page
Then the page opens as a board for Asha
And it opens as cards for Bala, still grouped by "Stage"
When Asha goes back to the default
Then the page opens as cards for her too
```

#### Scenario: An answer that comes late does not change the list under the user

```gherkin
Given cards are the site's default for a page of Jobs
When the user opens the page in a browser that has not seen it, and the server is slow
Then the list is there at once, as a table
When the user clicks the second Job
Then it is still a table with that Job open once the answers have come
And the page opens as cards the next time, before the server has answered
```

#### Scenario: A slow Table default does not hold the list back

```gherkin
Given the default view of Jobs also shows "Starts on"
When the user opens the list for the first time, and that default is slow
Then the list is there with its Job
And it shows "Starts on" once the default has come, and never went away meanwhile
```

#### Scenario: A link shows its own layout and changes nobody's choice

```gherkin
Given Asha left the page of Jobs as a table
When she opens a link to it as a board
Then it shows the board
And without the link the page still opens as a table for her
```

### Requirement: Sort from the top of the list

A list SHALL have a Sort button beside its grouping in every layout, for each column that sorts, and for when a record was created and last changed where its rows say so, shown as a column or not. The menu SHALL say which way round in words, and SHALL offer the list's own order again. Groups SHALL stay, each sorted inside. It SHALL be the same choice as a click on a heading, and kept for the person as that is. A list with no column that sorts keeps its own order.

#### Scenario: Asha finds the Job she added last

```gherkin
Given Jobs added in the order "One", "Two" and "Three", in a list that shows no date
When Asha sorts the list by "Created"
Then "Three" is first, and the list is sorted the same the next time
```

### Requirement: The box that adds says so

The box at the top of a list that adds to it SHALL look like adding, not searching, and while the user types it SHALL say what Enter does, and offer to search the list for the words instead. Where the page or the Table has further fields it SHALL offer a few of them; one the row cannot do without SHALL be asked for. A list that only names its Table SHALL have the box for whoever may add a row, where the Table numbers its rows itself, unless the page leaves it out.

#### Scenario: Asha adds an item and sees where it landed

```gherkin
Given a list of Items that a page only names the Table of
When Asha types "Tamarind" in the box at its top
Then a line under it says that Enter adds the Item "Tamarind", and the next that it can search instead
When she presses Enter
Then "Tamarind" is in the list, marked as just added, and open beside it
```

#### Scenario: Asha adds an item with its shelf

```gherkin
Given Asha has typed "Tamarind" in the box at the top of a list of Items
When she opens more details, chooses the shelf "Top" and adds it
Then the Item "Tamarind" is on the shelf "Top"
```

### Requirement: What was just added is easy to find

A row the user just added from the top of a list SHALL be scrolled to and stand out, in every layout, until they go on to another. Where the list opens its records beside it, it SHALL open there, unless something in the open record is written and not saved. The keyboard SHALL stay in the box, ready for the next one. A row somebody else adds SHALL NOT be marked.

#### Scenario: Two items one after another

```gherkin
Given Asha has added "Tamarind" from the top of a list of Items
When she goes on to type and add "Jaggery"
Then "Jaggery" stands out and is open, and "Tamarind" no longer stands out
```

### Requirement: Show only part of a list

A list SHALL have a Filter button for whatever it can be grouped by, with nothing declared. Choosing one value, such as one status, SHALL leave only the rows that have it, in every layout, and each value offered SHALL say how many rows it would leave. What the list is filtered by SHALL stand above it, each to be taken away by itself.

#### Scenario: Asha sees only the Jobs that are done

```gherkin
Given two Jobs in the stage "Open" and one in "Done"
When Asha filters the list by the stage "Done", which says it has 1
Then only that Job is listed, and "Stage: Done" stands above the list
And when she takes that away, all three are listed
```

### Requirement: A filter reaches and lasts as a search does

Like a search, a filter SHALL reach the rows a list otherwise leaves out. It SHALL end when the user adds a row, so that the new one is seen, and SHALL last only while the list is on the page.

#### Scenario: Asha adds an Item while the list is filtered

```gherkin
Given Asha has filtered the list of Items by the shelf "Top"
When she adds the Item "Tamarind" at the top of the list
Then the filter is gone, and "Tamarind" is listed
```
