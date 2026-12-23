## ADDED Requirements

### Requirement: Import into a Table from any app's page

An app's page SHALL be able to offer importing into one Table by naming it,
with nothing else declared. The person SHALL pick a file, choose where its
columns go, see what would change and import, on that page, with the same
matching, preview, check and confirmations as the Admin's import. Only that
Table is offered, and no new Table is made. A workbook of several sheets
SHALL ask which sheet to import, one at a time.

#### Scenario: Import a stock list on the app's own page

```gherkin
Given a pantry app whose page offers importing into its items
And the pantry holds 60 of "Rice" and 20 of "Salt"
And Asha, who cannot use the Admin, may add and change the items
When Asha picks a file with 65 of "Rice", 20 of "Salt" and 90 of "Dal" on that page and matches on the name
Then the page says 1 row changes, 1 is unchanged and 1 is added
And nothing in the pantry has changed yet
When she imports the file
Then the pantry holds 65 of "Rice", 20 of "Salt" and 90 of "Dal"
And she is still on the app's page
```

#### Scenario: A workbook's sheet is picked first

```gherkin
Given a pantry app whose page offers importing into its items
When a person picks a workbook with the sheets "Prices" and "Notes"
Then the page asks which sheet to import, and nothing is matched yet
When the person picks "Prices"
Then only the columns of "Prices" are offered for matching
```

### Requirement: An import on an app's page adds no row twice unasked

No other file SHALL be taken while a check or an import is running. When an
import without a match stops with some rows sent, or perhaps sent, the page
SHALL ask before adding the file's rows again.

#### Scenario: The connection drops part-way

- **WHEN** an import of 700 new rows, without a match, loses its connection
  after the first 500 were sent, and the person presses Import again
- **THEN** the page has said that the first 500 of 700 were sent, and asks
  before adding the rows again

### Requirement: An import offers what the person may do

An import SHALL offer only what the server says the person may do in that
Table: adding rows, changing rows, and the columns they may give a value. A
person who may do neither, or a Table whose rows nobody may change, SHALL get
the reason instead of a file picker. A file column that no offered column
fits SHALL stay unmatched, for the person to see.

#### Scenario: Two people, two sets of columns

```gherkin
Given a price list whose cost column only buyers may read and change
When a buyer and a shop assistant each open the import with a file of names, prices and costs
Then the buyer is offered the cost column
And the shop assistant is not, and the file's cost column stays unmatched
```

#### Scenario: Rows the person may not change are left out

```gherkin
Given a pantry where Asha may read every item but change only the ones she added
And Asha added "Rice" and Ben added "Salt"
When Asha imports a file with new counts for both, matched on the name
Then the page names the row of "Salt" as the one she may not change, and nothing has changed yet
When she imports the rest
Then the count of "Rice" is new and the count of "Salt" is as it was
```

#### Scenario: Someone who may only look

```gherkin
Given a person who may read the price list but not add or change its rows
When they open the page that offers importing into it
Then the page says they may not import, and offers no file picker
```

### Requirement: A check reveals nothing the person can't read

A check and an import SHALL match file rows only with rows the person can
read; a row they can't read counts as not there, as it does in every list. A
column the person can't read SHALL NOT be usable for matching. Where a file
gives a value for a column the person may change but not read, the check SHALL
count it as a change without comparing it, and say how many it could not
compare. A row the person can't read, or its values, SHALL never be named.

#### Scenario: Another person's row is not there

```gherkin
Given a visit list where each person reads and changes only their own visits
And Ben has a visit with the code "V-7"
When Asha checks a file with the code "V-7", matched on the code
Then the check says 1 row is added, as it does for a code nobody has
```

#### Scenario: A hidden value can't be guessed

```gherkin
Given a price list whose cost column shop assistants may change but not read
And "Rice" costs 41
When a shop assistant checks a file giving "Rice" a cost of 41, and then one giving 42
Then both checks give the same answer
And they say 1 value is in a column the person can't read
```

#### Scenario: A hidden column can't be matched on

```gherkin
Given a price list whose supplier code only buyers may read
When a shop assistant checks a file matched on the supplier code
Then the check is refused, saying they can't match on a column they can't read
```

### Requirement: A check names the rows a person may not add or change

A check SHALL be refused to a user who may neither add nor change rows of the
Table, nor change the matched rows because they are shared with them. For
anyone who may add or change rows of the Table it SHALL report each row they
may not, with the reason. A page SHALL leave out the rows its last check
reported so. An app's page SHALL check the whole file before sending any of it,
and send it only once the person has seen the rows left out.

#### Scenario: A row shared with the person can be checked

- **WHEN** a user who may only read a table checks a file that changes the one
  row shared with them for changing
- **THEN** the check says that row changes, as the import then does

## MODIFIED Requirements

### Requirement: Importing needs permission to add or change rows

An import request SHALL be refused as a whole, with nothing written, when the
user may not add the rows it would add or change the rows it would change.
This holds wherever in the request the refused row sits, and whether the
reason is the Table, the row or one of its columns.

#### Scenario: A user who can't add rows is turned away

- **WHEN** a user without permission to add rows to a table tries to import a
  file into it, or only to check it
- **THEN** the request is refused and no row is written

#### Scenario: A refused row in the middle stops the whole file

```gherkin
Given a person who may add visits only for the North region
When they import a file of three visits, the second for the South region
Then the import is refused, naming the South region
And no visit was added
When they check the same file
Then the check says two rows are ready and names the second as the one they may not add
```
