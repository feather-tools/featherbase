# Tables and Fields

## RENAMED Requirements

- FROM: `### Requirement: A Table's title column is chosen on its Columns page`
- TO: `### Requirement: A Table's title column is chosen on its Table Settings`

## MODIFIED Requirements

### Requirement: Add a column without rebuilding the table

A table already in use SHALL gain a new column at any time, from its Table
Settings, without touching the rows already in it. The new column
starts empty on every existing row.

#### Scenario: Add a column after rows already exist

- **WHEN** a builder adds a "Department" column to a table with rows in it
- **THEN** the column appears on every row, empty until someone fills it in

### Requirement: Rename a column or its label without losing data

A column's pane on its Table's Settings SHALL let a builder relabel a column (the name shown to
everyone) or rename it (its machine name) at any time; either way, the
values already stored under it stay attached and readable under the new
name. A definition change that takes one column out and adds another is
never read as a rename; it is refused like any other unasked removal.

#### Scenario: Fix a misspelled column name

- **WHEN** a column named "glor" is renamed to "floor"
- **THEN** every row's existing value moves with it and is readable under
  "floor"

#### Scenario: A rename typed as a new column

- **WHEN** the user saves a definition that replaces a filled-in "title"
  column with a new "headline" column
- **THEN** the save is refused, saying how to rename "title" instead, and
  every row still shows its title

### Requirement: Shaping a table requires the builder authority

Creating a table, adding or renaming its columns, choosing which columns its list shows for
everyone, and changing how its rows are identified SHALL all require the same authority:
System Manager. A table the platform itself depends on SHALL NOT have its columns changed this
way at all.

#### Scenario: A platform table's columns are closed to editing

- **GIVEN** a table the platform depends on
- **WHEN** a builder opens its Table Settings
- **THEN** it says the table's columns belong to the platform
- **AND** it offers no way to add or rename one

```gherkin
Given a table the platform depends on
When a builder opens its Table Settings
Then it says the table's columns belong to the platform
And it offers no way to add or rename one
```

#### Scenario: Only a System Manager changes the list for everyone

- **GIVEN** the user is not a System Manager
- **WHEN** the user opens the list of "Section Mapping"
- **THEN** the user can change which columns they see themselves
- **AND** nothing there changes the list for anyone else

```gherkin
Given the user is not a System Manager
When the user opens the list of "Section Mapping"
Then the user can change which columns they see themselves
And nothing there changes the list for anyone else
```

### Requirement: A Table's title column is chosen on its Table Settings

A column's pane on Table Settings SHALL offer Names Each Row on each column that can name a row, save the choice at once, and let it be cleared. It SHALL take effect straight away in the Table's list, its row headings and every link to its rows.

#### Scenario: Choosing a title

- **WHEN** a System Manager chooses the "Zone name" column as the title
- **THEN** Names Each Row is ticked on it, and a link to a row of that Table reads the row's zone name

#### Scenario: Columns that can't be a title

- **WHEN** a column is hidden, or holds a date, a tick, a link or another type that can't name a row by its own value
- **THEN** its pane does not offer Names Each Row, unless it is the title now

#### Scenario: Removing the title column

- **WHEN** the title column is removed
- **THEN** the Table has no title column
