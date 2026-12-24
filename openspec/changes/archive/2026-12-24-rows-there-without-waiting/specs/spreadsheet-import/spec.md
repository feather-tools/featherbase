## ADDED Requirements

### Requirement: Checking for rows already there keeps nobody waiting

The server SHALL go on answering other people while it checks whether a file's
rows are already there, however big the table and however alike its rows. The
check of each 500 rows SHALL take two seconds of the database's time at most.
When that is not enough, the import SHALL go on without the warning.

#### Scenario: Few distinct values in a big table

- **WHEN** a file of 500 rows from two shops goes into a table of 300,000 rows
  of those two shops, while someone else opens a page
- **THEN** the page opens without waiting for the check

#### Scenario: The database is too busy to say

- **WHEN** the check of the file's rows takes longer than two seconds
- **THEN** the import goes on without the warning
