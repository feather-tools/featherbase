# List View

## Purpose

Every Table gets a list of its rows in the Admin UI automatically — the same
list works for every Table, driven only by its columns. It's where the user
browses, narrows, and acts on rows without anyone building a screen for it.

## Requirements

### Requirement: Browse a table's rows

A Table's list SHALL show its rows a page at a time, with the total row
count, and opening a row SHALL take the user to its full form.

#### Scenario: Turn the page

- **WHEN** a table holds more rows than fit on one page and the user goes to
  the next page
- **THEN** the next set of rows appears, and the total count still shows how
  many rows the whole table has

#### Scenario: Open a row

- **WHEN** the user clicks a row's link in the list
- **THEN** that row's full form opens

### Requirement: Sort by any column

Clicking a column's heading SHALL sort the list by that column, and clicking
the same heading again SHALL reverse the order.

#### Scenario: Reverse the sort

- **WHEN** the user clicks "Due" to sort by it, then clicks "Due" again
- **THEN** the list re-orders from the opposite end

### Requirement: Narrow the list with filters

The user SHALL be able to add a filter on any column that holds a value, and
every filter added SHALL narrow the list further; each filter in use is
shown and can be removed on its own. A few of the list's own columns also
carry a quick filter above the list, for the filters used most. Filter boxes
SHALL be marked so password managers leave them alone, since they ask for no
login, and SHALL line up with each other.

#### Scenario: Add and remove a filter

- **WHEN** the user filters "Status" to "Open" and later removes that filter
- **THEN** only Open rows show while the filter is on, and removing it
  brings back every row

#### Scenario: A password manager leaves a filter box alone

- **WHEN** a person with a password manager opens a list with a "Name" filter
- **THEN** the box asks not to be filled in, and carries the manager's own mark to ignore it
- **AND** it keeps the same height and top edge as the filter boxes beside it

#### Scenario: Use a quick filter

- **WHEN** the user picks "Closed" in the quick filter above the list
- **THEN** only Closed rows show, and picking "All" brings every row back

### Requirement: Filters live in the page address

The filters on a list SHALL be kept in the page's address, so reloading the
page, using the browser's back button, or sharing the link shows the same
narrowed list.

#### Scenario: Open a filtered link

- **WHEN** the user opens a link to a table's list that carries a filter on
  "Stage"
- **THEN** the list opens already narrowed, with that filter shown

### Requirement: The list remembers how it's arranged

Sorting the list and choosing which columns show SHALL be remembered for that user on that
table, so returning to the list later — even after signing back in — shows it the same way.
This covers columns the user switched on as well as ones they switched off.

#### Scenario: Return after hiding a column

- **GIVEN** the user has hidden a column and sorted the list of a table
- **WHEN** the user later reopens the same table's list
- **THEN** the column is still hidden
- **AND** the list is still sorted the way they left it

```gherkin
Given the user has hidden a column and sorted the list of a table
When the user later reopens the same table's list
Then the column is still hidden
And the list is still sorted the way they left it
```

#### Scenario: Remarks is still there next time

- **GIVEN** the user has switched on Remarks in the list of "Section Mapping"
- **WHEN** the user signs out, signs back in and reopens that list
- **THEN** Remarks still shows

```gherkin
Given the user has switched on Remarks in the list of "Section Mapping"
When the user signs out, signs back in and reopens that list
Then Remarks still shows
```

### Requirement: The list offers what the user recently opened from it

Above a table's list, the user SHALL see the rows and filter combinations
they most recently opened from that table, each reachable in one click. The
trail is private to them. Only rows that still exist, and that the user can
read, are offered.

#### Scenario: Return to a recent filter

- **WHEN** the user filtered the table by "note = searchable", opened a row,
  and later comes back to the table's list
- **THEN** that row and that filter appear as recent, and clicking the filter
  applies it again

#### Scenario: A deleted row is no longer offered

- **WHEN** the user opened the rows "Aisle bin" and "Corner bin", deleted
  "Corner bin", and comes back to the table's list
- **THEN** "Aisle bin" appears as recent and "Corner bin" does not

### Requirement: Act on many rows at once

The user SHALL be able to change or delete several selected rows from one place, in the Admin's list and in a Table's
list on an app's page alike. The server SHALL check every selected row against the user's own permission, whichever
page asks. On a Table the platform stores, one refused row SHALL leave every selected row as it was, and the refusal
SHALL name that row as a link and say why.

#### Scenario: Change one field for many rows

- **WHEN** the user selects five rows and sets their "Status" to "Closed"
- **THEN** all five rows show "Closed"

#### Scenario: Delete several rows

- **WHEN** the user selects two rows and deletes them
- **THEN** both rows leave the list and the total count drops by two

#### Scenario: Several rows changed on an app's page

```gherkin
Given the items "Apricots" and "Beans" on the shelf "Top" and "Cumin" on the shelf "Bottom"
When the user picks "Apricots" and "Beans" on the app's page and sets their Shelf to "Bottom"
Then the app's page shows all three items on the shelf "Bottom"
And the Admin's list shows the same
```

#### Scenario: One picked row the user may not change

```gherkin
Given the user added the item "Apricots", may change only the items they added, and "Beans" was added by someone else
When the user picks both on the app's page and sets their Shelf to "Bottom"
Then the app's page says that no rows were changed and names "Beans" as a link
And both items stay on the shelf "Top"
```

#### Scenario: Several rows deleted on an app's page

```gherkin
Given the items "Apricots", "Beans" and "Cumin", which the user may delete
When the user picks "Apricots" and "Beans" on the app's page, chooses Delete rows and confirms
Then the app's page lists only "Cumin", with a total of 1
```

### Requirement: See a row's nested rows without opening it

A row that holds its own nested rows, such as an order's line items, SHALL
let the user expand it in place to see them, without leaving the list.

#### Scenario: Expand and collapse a row

- **WHEN** the user expands a row that has nested order lines
- **THEN** its lines appear beneath it, and collapsing it hides them again

### Requirement: Nested rows are only as visible as the rows they belong to

A list of nested rows, such as order lines, SHALL show only the lines that
belong to rows the user may see. If the user cannot see the owning table at
all, the list of its lines is empty.

#### Scenario: Only my own orders' lines

- **WHEN** a salesperson who may see only the orders they created lists the
  order lines
- **THEN** they see lines from their own orders and none from anyone else's

### Requirement: A list stays current while it is open

A list SHALL refresh on its own when another person adds, changes or deletes
a row of that table, without the user reloading.

#### Scenario: A colleague adds a row

- **WHEN** the user has a table's list open and someone else adds a row to
  that table
- **THEN** the new row appears in the user's list without a reload

### Requirement: A read-only connected table can be browsed but not changed here

A table connected to a source the platform can't write back to SHALL still
be sortable and filterable like any other list, but the list offers no row
selection, no bulk change, and no way to add a row directly.

#### Scenario: A read-only source has no selection

- **WHEN** the user opens the list for a table connected to a read-only
  external source
- **THEN** there is no row selection and no way to bulk-edit or add a row
  from that list

### Requirement: A date and time reads on the viewer's own clock

A value that records a moment SHALL show its day and its time on the viewer's own clock, while a plain date SHALL show the day as it was entered, wherever the viewer is.

#### Scenario: An early-morning time in India

- **WHEN** a row records 02:00 on 21-Oct-2024 India time and a user in India looks at the list
- **THEN** it reads 21-Oct-2024 02:00, not the day before

#### Scenario: A plain date on another clock

- **WHEN** a row's date is 09-Mar-2026 and a user in New York looks at the list
- **THEN** it reads 09-Mar-2026

### Requirement: A change to many rows happens to all of them or none

When the user changes or deletes several rows at once and one of them can't
be changed, no row SHALL change, and the user SHALL be told which row and
why. A table connected to an outside source can't undo a partly done change,
so there every row is tried and the rows that failed stay selected, each
named with its reason.

#### Scenario: One row can't be deleted

- **WHEN** the user selects three rows and deletes them, and the second has
  been submitted meanwhile
- **THEN** all three rows stay, and the user is told that nothing was
  deleted because the second row is submitted

#### Scenario: A connected table deletes what it can

- **WHEN** the user deletes three rows of a table connected to an outside
  database, and one of them was removed there meanwhile
- **THEN** the other two are deleted, the missing row stays selected, and
  the user is told that two of three were deleted and that row was not found

### Requirement: A refused change to many rows says what to fix

When a change to several rows is refused, the user SHALL be told each field
that was refused and why, not only that the values were invalid.

#### Scenario: A required field is cleared

- **WHEN** the user selects rows and clears a field every row must have
- **THEN** the user is told that field is required, and no row changes

### Requirement: Deleting many rows asks first

Before deleting several selected rows that nothing could bring back at once, the list SHALL ask the user to confirm, naming how many. Backing out deletes nothing. Where a Delete keeps the rows and the page can offer Undo, they are deleted at once and Undo is offered instead.

#### Scenario: The user backs out

- **WHEN** the user selects three rows on a page that offers no Undo, chooses to delete them and then cancels
- **THEN** all three rows stay and are still selected

### Requirement: The list says when it can't remember its arrangement

When a change to the list's sort or columns can't be remembered, the list
SHALL tell the user straight away. The change still applies on screen, but
the list will open the old way next time.

#### Scenario: Sorting while the server can't save

- **WHEN** the user sorts the list and the server fails to save it
- **THEN** the list is sorted, and a message says the sort won't be kept for next time

### Requirement: A list shows the table's list columns

A table's list SHALL lead with each row's title (the value that names it, such
as a customer's name), followed by the table's list columns, the columns
chosen for everyone to see. A table that names no title column, such as
Section Mapping, leads with the row ID instead. Every list of a table's rows,
such as one opened on the relationship map, leads the same way. The table's
other columns are on each row's form.

#### Scenario: The customers list leads with their names

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user opens the customers list
Then the user sees the list led by "Globex Ltd" and "Initech", without their row IDs
```

#### Scenario: Section Mapping shows its seven list columns

```gherkin
Given the table "Section Mapping" whose list columns are Section, MCH, Floor, Zone, Rack, Owner and Category
When the user opens its list
Then the user sees the row ID and those seven columns
And Remarks shows only on a row's form
```

#### Scenario: A table with no list columns shows its first two

```gherkin
Given a table with no list columns
When the user opens its list
Then the user sees the row ID and the table's first two columns
```

### Requirement: Show or hide any column for yourself

The user SHALL be able to switch any column they may read on or off in their own view of a
list, and see which of them are the table's list columns. The change is only for them, on that
table. The column a list leads with always stays.

#### Scenario: Remarks shows only for me

```gherkin
Given the table "Section Mapping" with Remarks not in its list
When the user switches on Remarks
Then the user's list shows Remarks
And a colleague's list of "Section Mapping" does not show Remarks
```

#### Scenario: Every column off leaves the row ID

```gherkin
Given the list of "Section Mapping"
When the user switches off every column
Then the user's list still shows each row's ID
```

#### Scenario: Every column off leaves each customer's name

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user switches off every column of the customers list
Then the user sees the list led by "Globex Ltd" and "Initech", without their row IDs
```

### Requirement: A System Manager can make their view everyone's default

A System Manager SHALL be able to make their whole view of a list the Table's default: its layout, columns, sort,
compact rows and the Links tab's choices. Before it is saved they SHALL see each setting named in words. A colleague's
own choices SHALL still apply on top; for a choice they have never made, the Table's default SHALL apply, and with no
default the platform's own. A save SHALL be kept with who made it and when, and SHALL be undoable while it is still
the Table's default (#1282 A4).

#### Scenario: My view becomes the default

- **GIVEN** a System Manager has switched on Remarks in the list of "Section Mapping"
- **AND** a colleague has never changed their own view of it
- **WHEN** the System Manager makes their view the default for everyone
- **THEN** the colleague's list shows Remarks

```gherkin
Given a System Manager has switched on Remarks in the list of "Section Mapping"
And a colleague has never changed their own view of it
When the System Manager makes their view the default for everyone
Then the colleague's list shows Remarks
```

#### Scenario: A colleague's own choices hold

- **GIVEN** a colleague has switched off Floor and switched on Notes in the list of "Section Mapping"
- **WHEN** a System Manager makes a default that includes Floor and leaves out Notes
- **THEN** the colleague's list still shows Notes
- **AND** the colleague's list still does not show Floor

```gherkin
Given a colleague has switched off Floor and switched on Notes in the list of "Section Mapping"
When a System Manager makes a default that includes Floor and leaves out Notes
Then the colleague's list still shows Notes
And the colleague's list still does not show Floor
```

#### Scenario: The default carries the layout, sort and compact rows

- **GIVEN** a System Manager has sorted the list of "Section Mapping" by Floor and switched on Compact Rows
- **AND** a colleague has never changed their own view of it
- **WHEN** the System Manager makes their view the default for everyone
- **THEN** the colleague's list is sorted by Floor with compact rows

```gherkin
Given a System Manager has sorted the list of "Section Mapping" by Floor and switched on Compact Rows
And a colleague has never changed their own view of it
When the System Manager makes their view the default for everyone
Then the colleague's list is sorted by Floor with compact rows
```

#### Scenario: Undo puts the previous default back

- **GIVEN** a System Manager has made their view the default for "Section Mapping"
- **WHEN** they undo it while it is still the Table's default
- **THEN** a colleague who never changed their view sees the previous default again

```gherkin
Given a System Manager has made their view the default for "Section Mapping"
When they undo it while it is still the Table's default
Then a colleague who never changed their view sees the previous default again
```

#### Scenario: Only a System Manager sets a default

- **WHEN** someone who is not a System Manager tries to make their view a Table's default
- **THEN** it is refused and the Table's default is as it was

```gherkin
When someone who is not a System Manager tries to make their view a Table's default
Then it is refused and the Table's default is as it was
```

### Requirement: Filter a list by a linked row's name

A list's quick filter for a column that links to another table's rows SHALL
let the user type part of a linked row's name and pick that row; the list
then shows only the rows linked to it. The filter only picks rows that exist;
it never offers to create one.

#### Scenario: Only Globex Ltd's orders show

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user types "Glo" into the orders list's quick customer filter and picks "Globex Ltd"
Then the user sees only the orders from "Globex Ltd"
```

#### Scenario: The customer filter offers no new customer

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user types "Glo" into the orders list's quick customer filter
Then the user is offered "Globex Ltd" and no way to create a customer
```

### Requirement: A picked link filter reads by the row's name

Once a linked row is picked, its quick filter SHALL show that row's name, not
its id, and so SHALL the filter as shown in use and in the list's recent
filters.

#### Scenario: The customer filter reads "Globex Ltd"

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user opens a link to the orders list filtered to the customer "Globex Ltd"
Then the user sees the quick customer filter reading "Globex Ltd"
```

#### Scenario: The filter in use names Globex Ltd

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user opens a link to the orders list filtered to the customer "Globex Ltd"
Then the user sees the filter in use reading "Customer = Globex Ltd"
```

#### Scenario: The recent filter names Globex Ltd

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
And the orders list filtered to the customer "Globex Ltd"
When the user comes back to the whole orders list
Then the user sees a recent filter reading "Customer = Globex Ltd"
```

### Requirement: A picked link filter clears in one click

One click SHALL clear a picked link filter and bring every row back.

#### Scenario: Both customers' orders show again

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
And the orders list filtered to the customer "Globex Ltd"
When the user clears the quick customer filter
Then the user sees the orders from both "Globex Ltd" and "Initech"
```

### Requirement: A filter names its column as the list does

A filter, as shown in use and in the list's recent filters, SHALL name its
column the way the list's heading does, not by the column's internal name.

#### Scenario: The filter in use names the Item column

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user opens a link to the orders list filtered to the item "Widgets"
Then the user sees the filter in use reading "Item = Widgets"
```

### Requirement: A link in a list reads as the linked row's name

A list cell that links to another table's row SHALL show that row's title,
not its id, and open that row. A linked row the user may not read keeps its
id.

#### Scenario: The Widgets order's customer reads "Globex Ltd"

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user opens the orders list
Then the user sees the customer of the order "Widgets" as "Globex Ltd"
```

#### Scenario: Globex Ltd opens from an order

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
When the user opens the orders list and clicks the customer of the order "Widgets"
Then the user sees the customer "Globex Ltd"
```

### Requirement: A row with no name is never a blank

A row whose title is blank SHALL lead its own list by its id. Where it is
shown as a link or in a filter, it SHALL read the way other screens show an
untitled row: a few of its own values, or else its table and id. It is never
a blank.

#### Scenario: A nameless customer is listed by its id

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
And a customer "cust-3" with no name, with the order "Bolts"
When the user opens the customers list
Then the user sees the customer "cust-3" listed by its id
```

#### Scenario: A nameless customer's order reads its id

```gherkin
Given the user is a System Manager
And orders from the customers "Globex Ltd" and "Initech"
And a customer "cust-3" with no name, with the order "Bolts"
When the user opens the orders list
Then the user sees the customer of the order "Bolts" read by its id "cust-3"
```

### Requirement: A list row is one line

Every row of a list shown as a table, and its header, SHALL be one line, in both
Comfortable and Compact Rows, whatever its values hold. A long value SHALL be
clipped with an ellipsis and SHALL show in full on hover and on the row's page.
A column SHALL be as wide as its content up to a maximum.

#### Scenario: A very long note

- **WHEN** a row holds a note of several hundred characters
- **THEN** the row is as tall as its neighbours and the note ends in an ellipsis
- **AND** hovering the note shows all of it

#### Scenario: A value that fits

- **WHEN** the person hovers a value that isn't clipped
- **THEN** no tooltip repeats it

### Requirement: A list says when more columns lie to the right

While columns lie past the right edge the list SHALL say so and offer a way to
scroll to them, and the row's name SHALL stay in view while scrolling sideways.

#### Scenario: More columns than fit

- **WHEN** a list has more columns than fit its width
- **THEN** a fade and an arrow show at the right edge, and the arrow scrolls right
- **AND** the row's name stays in view while scrolling, and the fade goes at the far right

### Requirement: A list's controls leave the room to its rows

The list's search, filter boxes, Status, Add filter, Quick Filter and Views SHALL share one line where they fit,
none an unlabelled icon. The filter-building row SHALL stay closed until asked for; applied filters still show and
can be removed while it is closed. The row count SHALL read on the title's line. At 1280×800 the first row SHALL
start within the top two fifths, not counting the notice across the top until the instance is set up.

#### Scenario: Opening a list

- **WHEN** a person opens a list with no filters
- **THEN** the Add filter button shows and the row for building a filter does not

#### Scenario: A filter already applied

- **WHEN** a person opens a list whose address carries a filter
- **THEN** the filter shows as a chip they can remove, with the row for building one still closed

### Requirement: The Add filter row offers the box its column calls for

The Value box of the row for building a filter SHALL suit the chosen column and
condition: the same picker as the quick filter for a link compared with = or !=,
a dropdown for a Choice compared with = or !=, a date or number input for those
columns, and a text box for `like`. A value SHALL NOT survive a change to a
different kind of box.

#### Scenario: A link column

- **WHEN** the person chooses a link column with =
- **THEN** Value is a picker of rows by name, and the filter matches the row picked

#### Scenario: Changing the condition

- **WHEN** the person types a number and changes the condition to `like`
- **THEN** Value becomes an empty text box

### Requirement: A link box reads as a picker and password managers leave it alone

A link box SHALL show that it is a picker, and password managers SHALL be asked to
leave it alone, in filters and on forms. Its list SHALL carry a search box at the
top and SHALL sort by the name shown wherever it has a name to sort by.

#### Scenario: Clicking a link filter

- **WHEN** the person clicks a link filter
- **THEN** the first values show sorted by name, and typing in the list's search box narrows them

### Requirement: Filter for blank values
A list SHALL filter a column for **is blank** (no value, or empty text) and **is not blank** (any other
value), with no value to type.

#### Scenario: Is blank finds empty and empty-text values

```gherkin
Given a table with a row whose name is empty, a row whose name is empty text and a row named "Asha"
When the user filters name is blank
Then the list shows the first two rows
And name is not blank shows only "Asha"
```

### Requirement: The list remembers its last filters

A table's list SHALL remember the filters the user last left on it, for that user on that table and across sign-ins, beside its sort and columns. Opening the list with no filters in its address SHALL bring those filters back, shown in the address. Opening it through an address that names filters SHALL show exactly those and leave the remembered ones unchanged. A "Clear filters" control SHALL take every filter off, and the list then opens unfiltered.

#### Scenario: Come back to a filtered list

- **GIVEN** the user filtered the Department list to Store Attakulangara
- **WHEN** the user later opens the Department list from the sidebar
- **THEN** the list opens filtered to Store Attakulangara, with that filter shown

#### Scenario: A link's own filters win

- **GIVEN** the user left the Department list filtered to Store Attakulangara
- **WHEN** the user opens a link to the Department list filtered to Store Lakeside
- **THEN** the list shows Store Lakeside
- **AND** opening the list from the sidebar afterwards still shows Store Attakulangara

#### Scenario: Clear every filter

- **WHEN** the user chooses Clear filters on a filtered list
- **THEN** no filter is left on
- **AND** the list opens unfiltered next time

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

### Requirement: Each person's view of a list is remembered

The view a person chooses SHALL be remembered for them on that Table, across sign-ins. A Table with no choice yet SHALL open on Table With Panel, or on List And Record when the Table is marked as a queue. At phone width the list SHALL show as Table.

#### Scenario: Back to the same view

```gherkin
Given the user switched the Department list to List And Record
When the user signs out, signs back in and reopens that list
Then it opens in List And Record
```

#### Scenario: A queue opens on its cards

```gherkin
Given a Table is marked as a queue and the user has never chosen a view for it
When the user opens its list
Then it opens in List And Record
```

### Requirement: The open record is in the address

The record open in a list's panel SHALL be part of the page's address, so going back, reloading or opening a copied link SHALL show the same list with the same record open.

#### Scenario: A pasted link opens the record beside its list

```gherkin
Given the user copies the address while Anitha's record is open beside the Job Assignment list
When a colleague who can read Job Assignment opens that address
Then they see the Job Assignment list with Anitha's record open
```

### Requirement: A person can go back to the Table's default view

A person whose view of a list differs from the Table's default SHALL be able to reset it, which SHALL clear only
their own choices for that Table (#1282 A4).

#### Scenario: Reset to the Table's default

- **GIVEN** a Table has a default sorted by Floor and a colleague sorted it by Name
- **WHEN** the colleague resets to the Table's default
- **THEN** their list is sorted by Floor
- **AND** another colleague's own sort is unchanged

```gherkin
Given a Table has a default sorted by Floor and a colleague sorted it by Name
When the colleague resets to the Table's default
Then their list is sorted by Floor
And another colleague's own sort is unchanged
```

### Requirement: Showing retired rows and grouping are remembered

On a Table whose rows can be retired, the list SHALL offer Status: Active, Deleted or All, Active by default (#1623); on the platform's own records the word is Retired. The Status chosen and a board's grouping SHALL be remembered for that person on that Table. Under Deleted or All, each such row
SHALL be marked with that word (#1282 A4).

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

A Table's design SHALL be changed on its Table Settings page, reached from one link in the list's More for whoever may change it (#1623). The page SHALL be full-width lists in order: Columns, Who Can Use It and This Table (Name, Row IDs, Views, Merge, Archive, Delete). Each list SHALL have a heading with its count and at most one action on its right. Each action keeps the condition it had in More; a list or line with nothing this person may do is left out.

#### Scenario: A manager finds the design on Table Settings

```gherkin
Given a System Manager on the list of "Task"
When the user opens More
Then it offers Import and Table Settings, and not Edit Columns, Permissions or Delete Table
When the user chooses Table Settings
Then the page "Task Settings" shows the lists Columns, Who Can Use It and This Table
```

### Requirement: A column or a role opens in a pane beside the lists

Opening a column or a role on Table Settings SHALL open its pane beside the lists, which narrow to make room (#1623). A column's pane SHALL offer its label, Rename, Make link or Make text and a link's target, the title, In List, Required and Remove Column; on a Table read from an outside database, only the label, In List and the title. A role's pane SHALL offer Read, Change, Add and Delete, and Submit, Cancel and Amend where the rows are submitted or the role holds one.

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

### Requirement: An app's page places a Table's list

An app's page SHALL be able to place the list of one of its Tables, naming only the Table. It SHALL show the person the same columns, sort, Search, field boxes and pages as the Admin's list. Its filters, sort and page SHALL live in the page's own address under the list's own names, leaving the page's path and other parameters as they were, and the person's sort and filters SHALL be remembered as in the Admin.

#### Scenario: An app's page lists what the Admin lists

```gherkin
Given the items "Apricots", "Beans" and "Cumin" on the shelves "Top", "Top" and "Bottom"
When the user narrows the list on the app's page to the shelf "Top" and sorts it by quantity
Then the app's page lists "Beans" before "Apricots"
And the page's own address is kept, with the list's filters and sort beside it
And the Admin's list, with the same filter, lists "Beans" before "Apricots"
```

### Requirement: Table Settings shows the rules other apps add

Table Settings SHALL list the rules other apps add to the Table, in the order they run after the Table's own (#1623). Each names its app, as a link to it where the viewer may open it, what it checks on each save and what it refuses. A rule whose app is switched off SHALL be marked paused: it does not run. Anyone who may read the Table sees the list; a Table no app adds a rule to has none.

#### Scenario: Two apps' rules on Shop Store

```gherkin
Given the apps "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"
When a System Manager opens its settings
Then the rules read, in order, "Alpha rules" checking "Every store needs a code", then "Zeta rules" checking "Marks the trail" and refusing "Keeps a store that has a code"
And neither is paused
```

#### Scenario: A switched-off app's rule is paused

```gherkin
Given the apps "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"
And "Alpha rules" is switched off
When a System Manager opens its settings
Then the rule from "Alpha rules" is paused and the rule from "Zeta rules" is not
```

#### Scenario: A reader sees the rules

```gherkin
Given the apps "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"
And the user may only read "Shop Store"
When the user opens its settings
Then the user sees both rules
```

#### Scenario: No app adds a rule to Shop Store

```gherkin
Given no app adds a rule to the table "Shop Store"
When a System Manager opens its settings
Then no rules from other apps are listed
```

### Requirement: An app's list shows its filters and Status as the Admin's does

An app's list SHALL show every filter on it: in its box where a box shows it, otherwise as a chip the person can take off, with Clear All Filters and Add filter as in the Admin's list. A link column's box and Add filter's value SHALL pick a row the person may read. Where the Table keeps its deleted rows, it SHALL offer Status (Active, Deleted, All), remembered for the person as in the Admin, and mark a deleted row.

#### Scenario: An app's list shows a filter it has no box for as a chip

```gherkin
Given the items "Apricots", "Beans" and "Cumin" with the quantities 5, 2 and 1
When the user adds the filter "Quantity > 1" on the app's page with Add filter
Then the app's page lists "Apricots" and "Beans"
And the filter shows as the chip "Quantity > 1"
And its ✕ takes it off, and the app's page lists all three items again
```

#### Scenario: An app's list shows its retired items under Status Retired

```gherkin
Given the items "Apricots", "Beans" and "Cumin", of which "Cumin" is deleted
When the user opens the app's page
Then the app's page lists "Apricots" and "Beans"
And under the Status "Deleted" it lists only "Cumin", marked Deleted
```

### Requirement: An app's list is explored as the Admin's is

An app's list SHALL offer Quick Filter, Linked to… and Not linked to…, Choose Columns, Compact Rows, and the count and total of the rows its filters keep, each working as in the Admin's list. The columns, the density and whether Quick Filter is open SHALL be the person's own for that Table, the same on the app's page and in the Admin.

#### Scenario: A value picked in Quick Filter on an app's page narrows its list

```gherkin
Given the items "Apricots" and "Beans" supplied by "Hillside Farm", and "Cumin" by "Riverbank Mill"
When the user opens Quick Filter on the app's page and picks "Hillside Farm"
Then the app's page lists "Apricots" and "Beans"
And the pick shows as the chip "Supplier: Hillside Farm"
And the shelf "Bottom" counts 0
```

#### Scenario: Not linked to… on an app's page keeps the rows with no link to the one picked

```gherkin
Given the items "Apricots" supplied by "Hillside Farm" and "Cumin" by "Riverbank Mill"
When the user adds "Not linked to" the supplier "Hillside Farm" on the app's page with Add filter
Then the app's page lists only "Cumin"
And the filter shows as the chip "Not linked to Supplier: Hillside Farm"
```

#### Scenario: Columns chosen on an app's page show in the Admin's list too

```gherkin
Given the item "Apricots" on the shelf "Top"
When the user takes the column "Shelf" off the app's list with Choose Columns
Then the Admin's list of Items has no column "Shelf"
```

#### Scenario: An app's list totals the rows its filters keep

```gherkin
Given the items "Apricots", "Beans" and "Cumin" on the shelves "Top", "Top" and "Bottom" with the quantities 5, 2 and 1
When the user narrows the app's list to the shelf "Top"
Then the list says "Σ Quantity: 7"
```

### Requirement: A list read refuses a filter value its column can't take

A list read SHALL answer 400, naming the column, when a filter's value is not text, a number, true, false or empty (or, for "in" and "not in", a list of those), or when it is none of the values its column can hold.

#### Scenario: A hand-made filter value

- **WHEN** a list is read with a filter whose value is an object, or the text "abc" on a whole-number column
- **THEN** the answer is 400 and its message names the filter's column

### Requirement: A default can be for one page of an app

A default SHALL be able to name one page of an app that shows the Table, and SHALL then change that page only. It SHALL
be set, kept and undone as the Table's own default is.

#### Scenario: One page's default leaves the Table's own alone

```gherkin
Given the Table "Section Mapping" has compact rows as its default
When a System Manager makes a board grouped by Floor the default for the page "planner:sections"
Then that page opens as a board grouped by Floor
And the Table's own list still opens with compact rows
When the System Manager undoes the page's default
Then that page has no default
And the Table's own list still opens with compact rows
```

### Requirement: Pick a choice column's value in the list

Every choice column a list shows, such as a task's "Status", SHALL let the user pick its value straight from the list, from the column's own choices in their order, and SHALL save it at once, without opening or selecting the row. A choice column that is not required SHALL also let the user clear it there.

#### Scenario: Move a task along

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the task "Buy milk" that is Open
When the user picks WIP for "Buy milk" in the list
Then "Buy milk" is WIP, and still WIP when the list is opened again
And the user is still on the list, with no task open and none selected
```

#### Scenario: Clear a status that is not required

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the task "Buy milk" that is Waiting
When the user clears the status of "Buy milk" in the list
Then "Buy milk" has no status
```

### Requirement: A choice the user may not change reads as plain text

Where the user may not change a row, or that column of it, the cell SHALL show its value as it does today and offer nothing to pick. A status that a Workflow moves SHALL stay plain text too, since only the Workflow's actions change it.

#### Scenario: Only the user's own tasks can be moved

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the user may read every task but change only the ones they added
And the user's own task "Buy milk" and a colleague's task "Call the plumber"
When the user opens the list
Then the user can pick the status of "Buy milk"
And the status of "Call the plumber" is plain text
```

#### Scenario: A Workflow moves the status

```gherkin
Given the table "Task" with a choice column "Status" moved by an active Workflow
And the task "Buy milk" that is Open
When the user opens the list
Then the status of "Buy milk" is plain text
```

### Requirement: A refused choice goes back and says why

When a picked value can't be saved, the cell SHALL go back to what it was, and the list SHALL say why, naming the row, and show the row as it now is. A change someone else made first is never overwritten.

#### Scenario: A colleague changed the task before the user moved it

```gherkin
Given the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done
And the user has the list open with the Open task "Call the plumber"
When a colleague renames it to "Call the plumber before noon" and the user then picks Done for it
Then the task is still Open, and the list says someone else changed it first
And the list shows "Call the plumber before noon"
```
