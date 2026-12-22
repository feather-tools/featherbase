# List View

## MODIFIED Requirements

### Requirement: A list's controls leave the room to its rows

The list's search, its filter boxes, Status, its Add filter button, Quick Filter and
Views SHALL share one line where they fit; no control on it is an unlabelled icon. The row for building a filter SHALL stay closed until
the person asks for it, and filters already applied SHALL still show and be
removable while it is closed. The row count SHALL read on the title's line. On a
desktop window of 1280×800 the first row SHALL start within the top two fifths,
not counting a notice across the window's top that lasts until the instance is set up.

#### Scenario: Opening a list

- **WHEN** a person opens a list with no filters
- **THEN** the Add filter button shows and the row for building a filter does not

#### Scenario: A filter already applied

- **WHEN** a person opens a list whose address carries a filter
- **THEN** the filter shows as a chip they can remove, with the row for building one still closed

### Requirement: A list can be read in three views

A Table's list SHALL offer three views, chosen under Layout in the list's Views menu, by name: Table, where a row opens the record's own page; List And Record, where cards stand on the left and the open record beside them; and Table With Panel, where the table stays whole and the open record slides over its right side. List And Record and Table With Panel SHALL show the same record panel.

#### Scenario: Reading a record beside the list

```gherkin
Given the user opens the Job Assignment list
When the user switches it to List And Record and chooses Anitha's card
Then Anitha's record shows beside the cards
And the cards stay where they were
```

#### Scenario: The panel over the table

```gherkin
Given the user opens the Job Assignment list in Table With Panel
When the user chooses Anitha's row and presses the down arrow
Then the next row's record shows in the panel
And pressing Escape closes the panel with that row still marked
```

### Requirement: Showing retired rows and grouping are remembered

On a Table whose rows can be retired, the list SHALL offer Status: Active, Retired or All, Active by default (#1623). The Status chosen and a board's grouping SHALL be remembered for that person on that Table. Under Retired or All, each retired row
SHALL be marked Retired (#1282 A4).

#### Scenario: Retired rows still show next time

- **GIVEN** the user chose All under Status in the list of "Section Mapping"
- **WHEN** the user reopens that list
- **THEN** retired rows show and Status reads All

```gherkin
Given the user chose All under Status in the list of "Section Mapping"
When the user reopens that list
Then retired rows show and Status reads All
```

### Requirement: A list's rows are Comfortable or Compact

A list SHALL show its rows Comfortable by default, and the user SHALL be able to switch them to Compact Rows under Rows in the list's Views menu:
shorter rows with smaller text. Compact Rows SHALL keep every column the list shows. The choice SHALL be
remembered for that user on that table.

#### Scenario: Compact keeps the columns

- **WHEN** the user switches the list of sites to Compact Rows
- **THEN** the rows are shorter and every column of the list still shows

#### Scenario: The sites list stays compact

```gherkin
Given the user switched the list of sites to its compact layout
When the user signs in again and opens the list of sites
Then Enchakkal shows in Compact Rows with every column
And the list of plants still shows all its columns
```

### Requirement: Tick a yes/no column in the list

Every yes/no column a list shows, such as "Done", SHALL be drawn as a round tick on every row ticked only on rows where it is yes, and never as the square box that picks rows (#1623). One click SHALL change it and save at once, without opening or selecting the row.

#### Scenario: Complete a task and reopen it

```gherkin
Given the table "Task" with a yes/no column "Done"
And the unfinished task "Buy milk" and the finished task "Send the invoice"
When the user ticks "Buy milk"
Then "Buy milk" is done, and still done when the list is opened again
When the user unticks "Buy milk"
Then "Buy milk" is no longer done
```

#### Scenario: Every task shows its tick

```gherkin
Given the table "Task" with a yes/no column "Done"
And the finished task "Send the invoice", the unfinished task "Buy milk" and the task "Book the van" where "Done" was never set
When the user opens the list
Then every task shows a tick, and only "Send the invoice" is ticked
```

#### Scenario: Ticking leaves the row closed and unselected

```gherkin
Given the table "Task" with a yes/no column "Done"
And the unfinished task "Buy milk"
When the user ticks "Buy milk"
Then the user is still on the list, with no task open and none selected
```

### Requirement: A tick the user may not change is greyed

Where the user may not change a row, or that column of it, its tick SHALL still show whether it is yes or no, but SHALL be greyed and not answer to a click.

#### Scenario: Only the user's own tasks can be ticked

```gherkin
Given the table "Task" with a yes/no column "Done"
And the user may read every task but change only the ones they added
And the user's own task "Buy milk" and a colleague's task "Call the plumber"
When the user opens the list
Then the user can tick "Buy milk"
And the tick of "Call the plumber" is greyed
```

### Requirement: A refused tick goes back and says why

When a tick can't be saved, it SHALL go back to what it was, and the list SHALL say why and show the row as it now is. A change someone else made first is never overwritten.

#### Scenario: A colleague changed the task first

```gherkin
Given the table "Task" with a yes/no column "Done"
And the user has the list open with the unfinished task "Call the plumber"
When a colleague renames it to "Call the plumber before noon" and the user then ticks it
Then the task is still unfinished, and the list says someone else changed it first
And the list shows "Call the plumber before noon"
```

## ADDED Requirements

### Requirement: A list's title stands alone

A list SHALL show no breadcrumb above its title, and its create button SHALL read "New", whatever the Table is called (#1623).

#### Scenario: The Task list

```gherkin
Given the table "Task" in the module "Tasks"
When the user opens its list
Then the title reads "Task" with no "Tasks / Task" above it
And the create button reads "New"
```

### Requirement: Views holds how the list is drawn

The list SHALL offer one Views menu holding the layout, the row height, the columns shown, the other ways to see the Table (Report, and Kanban, Calendar, Gantt and Checklist where the Table allows them), saving the view and the Table's default. Tree Of All SHALL be offered only on a Table that links to another Table or that another Table links to (#1623).

#### Scenario: A flat Table has no tree

```gherkin
Given the table "Task" with no links to or from another Table
When the user opens Views on its list
Then it offers Table, List And Record and Table With Panel, Comfortable and Compact Rows, and Choose Columns
And it does not offer Tree Of All
```

#### Scenario: A linked Table has its tree

```gherkin
Given the table "Store" that the table "Section" links to
When the user opens Views on the list of stores
Then it offers Tree Of All
```

### Requirement: Quick Filter opens on demand, as each person left it

The Quick Filter panel SHALL open from the labelled Quick Filter button in the filter row (#1623). It SHALL be closed on a Table where the person has never opened it. Once they open or close it, that Table's list SHALL open the same way for them next time, and for no one else. Reset to the Table's Default SHALL close it.

#### Scenario: Closed until opened

```gherkin
Given the table "Task" with a choice column "State"
When the user opens the list of tasks for the first time
Then Quick Filter is closed and its button reads "Quick Filter"
```

#### Scenario: Remembered for that person on that Table

```gherkin
Given the table "Task" with a choice column "State" and the user opened Quick Filter on its list
When the user opens the list of tasks again
Then Quick Filter is open
And another user opening the list of tasks finds it closed
```

### Requirement: Table design lives on Table Settings

A Table's design SHALL be changed on its Table Settings page, reached from one link in the list's More for whoever may change it (#1623). The page SHALL be full-width lists in order: Columns, Who Can Use It, Rules From Other Packages and This Table (Name, Row IDs, Views, Merge, Archive, Delete). Each list SHALL have a heading with its count and at most one action on its right. Each action keeps the condition it had in More; a list or line with nothing this person may do is left out.

#### Scenario: A manager finds the design on Table Settings

```gherkin
Given a System Manager on the list of "Task"
When the user opens More
Then it offers Import and Table Settings, and not Edit Columns, Permissions or Delete Table
When the user chooses Table Settings
Then the page "Task Settings" shows the lists Columns, Who Can Use It and This Table
```

### Requirement: A column or a role opens in a pane beside the lists

Opening a column or a role on Table Settings SHALL open its pane beside the lists, which narrow to make room (#1623). A column's pane SHALL offer what the Columns page offers for it: label, column name (Rename), type (Make link, Make text, a link's target), the title column, In List, Required and Remove Column. A role's pane SHALL offer every right the Permissions page offers for that Table.

#### Scenario: A column opens beside the lists

```gherkin
Given a System Manager on the settings of "Task"
When the user opens the column "State"
Then its pane shows the label "State", the type "Choice" and the choices "Open" and "Closed"
When the user changes the label to "Stage" and saves
Then the Columns list names it "Stage"
```

### Requirement: Ticks on Table Settings save at once

In List, Required and each right SHALL be ticked in the lists of Table Settings as well as in a pane, and a tick SHALL be saved at once (#1623). A refused tick SHALL go back and say why.

#### Scenario: In List is ticked in the list

```gherkin
Given a System Manager on the settings of "Task"
When the user unticks In List for "State" in the Columns list
Then the list of tasks has no State column
```

#### Scenario: A right is ticked in the list

```gherkin
Given the role "Task Reader" may only read "Task" and a System Manager on its settings
When the user ticks Change for "Task Reader" in Who Can Use It
Then a person with the role "Task Reader" may change a task
```

#### Scenario: A reader has no Table Settings

```gherkin
Given the user can only read the table "Task"
When the user opens More on its list
Then it does not offer Table Settings
```

### Requirement: One page needs no page controls

The list SHALL show its range and Prev and Next only when its rows run to more than one page (#1623).

#### Scenario: Five tasks

```gherkin
Given the table "Task" with five tasks
When the user opens its list
Then it shows no "1–5 of 5" and no Prev or Next
```
