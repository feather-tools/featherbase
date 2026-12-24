## MODIFIED Requirements

### Requirement: A fully overlapping append is deliberate

When the user chooses no matching column and every incoming row is already there, the import SHALL warn that appending adds another set and require explicit acknowledgement before proceeding. The user SHALL be able to choose a matching column instead; deliberate append remains available, and an inability to check overlap SHALL NOT be treated as proof that no rows overlap.

#### Scenario: Appending the identical file waits for acknowledgement

```gherkin
Given the user has imported 61 zones with their populations
When the user imports the identical zones file without choosing a matching column
Then the import waits for acknowledgement that 61 more rows will be added
And the user can choose the suggested zone codes instead
```

#### Scenario: The acknowledged append adds the second set

```gherkin
Given the user has imported 61 zones with their populations
And the user has been warned that appending the identical zones file adds 61 more rows
When the user explicitly acknowledges the append
Then the zones contain 122 rows
```

#### Scenario: Readable overlap does not require permission to change rows

```gherkin
Given the user can read and append the zones but cannot change existing zones
When the user checks overlap before appending the identical zones file
Then all 61 rows are reported as overlapping without an available matching key
```

## REMOVED Requirements

### Requirement: An import on an app's page adds no row twice unasked

**Reason**: The Admin now keeps the same promise.
**Migration**: See "A stopped import adds no row twice unasked".

## ADDED Requirements

### Requirement: Rows count as already there by value

A file's rows are already there when each has a distinct nonblank value matching
exactly one readable existing row in an eligible mapped column whose values the
user may read. They SHALL also count as there when each is held, once or more,
by a readable row with every value it gives in the columns the user may read.

#### Scenario: Rows that are there twice are still warned about

- **WHEN** a file's rows are in the table twice already and the user imports the
  same file again without a matching column
- **THEN** the import waits for acknowledgement, and offers no matching column,
  since no value names one row

#### Scenario: A value many rows share is no overlap

- **WHEN** the user imports one new item for a shelf that already holds items
- **THEN** the import adds it without a warning

### Requirement: A stopped import adds no row twice unasked

When an import into an existing table stops with rows sent, or perhaps sent, it
SHALL say how many were sent before it stopped. Without a matching column it
SHALL then ask before adding the file's rows again, also when the same file is
picked again or the user has left the import and come back. This holds in the
Admin and on an app's page. On an app's page, no other file SHALL be taken
while a check or an import is running.

#### Scenario: The connection drops part-way

- **WHEN** an import of 700 new rows, without a match, loses its connection
  after the first 500 were sent, and the person presses Import again
- **THEN** the import has said that the first 500 of 700 were sent, and asks
  before adding the rows again

#### Scenario: Pressed again in the Admin

- **WHEN** the same happens in the Admin
- **THEN** it says the same and asks the same, and does not say that the
  choices changed
