## MODIFIED Requirements

### Requirement: The ticket page lists the rows it covers
A ticket that the instance's Data Quality Row Table names SHALL list those rows on its Request tab to everyone
who can see the ticket and may read Data Quality Row, under a count of how many there are and how many are fixed.
Each row SHALL show its Table, the row, what is wrong, and whether it is fixed (with the day) or open; open rows
come first.

#### Normative details for the whole requirement

- A row and its status SHALL link to the affected record and to its Data Quality Row record, each only for a
  viewer who may read it; for anyone else they SHALL be plain text.

#### Scenario: Everyone who can see the ticket sees the rows it covers

```gherkin
Given Anjali's Data Quality Issue covers 3 rows, one fixed on 07-Nov-2026
And everyone signed in may read Data Quality Row
When Anjali, Bala or Colleague opens the ticket
Then each sees the same 3 rows, the open ones first
And the list reads "3 records · 1 fixed"
```

#### Scenario: A row links to its record only for someone who may read it

```gherkin
Given Anjali's Data Quality Issue covers the Section "North Grocery", which only Tickets support may read
And everyone signed in may read Data Quality Row
When Bala opens the ticket
Then "North Grocery" links to its Section record
And when Anjali opens the ticket, "North Grocery" is plain text
```

#### Scenario: Someone who may not read Data Quality Row gets no list

- **WHEN** a viewer who can see the ticket but may not read Data Quality Row opens it
- **THEN** the page opens without the rows it covers

### Requirement: Tickets reads only the covered rows it shows
Tickets SHALL read the Data Quality Row Table only for the columns it shows, only the rows of the ticket being
opened, and only after the viewer has read that ticket. Until an administrator lists Data Quality Row among
Tickets' linked Tables, the page SHALL open without the list, and support SHALL be told that the list needs
both that and a grant to read Data Quality Row.

#### Scenario: Until Data Quality Row is a linked Table the page opens without the list

```gherkin
Given Data Quality Row is not among Tickets' linked Tables
When Anjali opens her Data Quality Issue
Then the page opens without the rows it covers
And Bala, of Tickets support, is told to list Data Quality Row in linked_tables
```
