# External Data Sources

## REMOVED Requirements

### Requirement: Find a source and its databases from the sidebar

**Reason**: The Admin sidebar is for moving around; the data sources moved to the Settings page (#1623).
**Migration**: "Find a source and its databases from Settings" below.

## ADDED Requirements

### Requirement: Find a source and its databases from Settings

The Settings page SHALL list each data source under Data Sources (#1623) and, under it, the databases it
reads, and choosing a database opens it in the browser.

#### Scenario: The source and its two databases are listed

```gherkin
Given a MotherDuck source reading the databases "sales" and "stock"
When the user opens Settings
Then it shows the source with "sales" and "stock" under it
```

## MODIFIED Requirements

### Requirement: Browse what a data source holds

Opening a data source SHALL let a System Manager see its tables and their
columns, each with a proposed type. A database table with no single column
that identifies each row SHALL be shown as unusable for connecting, saying
why. A warehouse table declares no such column, so it SHALL be browsable all
the same: search its tables by database and schema, then preview a chosen
table's size, columns and first rows.

#### Scenario: A table with no way to address a row

- **WHEN** a builder browses a data source and opens a table whose only
  unique key spans two columns together
- **THEN** it is shown as unusable, saying it needs one column that
  identifies each row on its own

#### Scenario: A warehouse table's size and first rows show

```gherkin
Given a MotherDuck source reading the databases "sales" and "stock"
When the user opens "sales", picks the schema "main" and the table "stores"
Then they see how many rows and columns "stores" has, its first rows and its column names
```

#### Scenario: Someone who is not a System Manager sees no source

```gherkin
Given a MotherDuck source reading the databases "sales" and "stock"
When a user who is not a System Manager looks for it
Then Settings lists no data source, and opening the source's browser is refused
```
