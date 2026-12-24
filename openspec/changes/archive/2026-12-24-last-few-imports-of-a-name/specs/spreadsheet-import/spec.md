## MODIFIED Requirements

### Requirement: The same file is known by its contents, or its name and a row

A file counts as already imported by its contents, under any name, or by its
name and sheet when some of its rows are among those the last five imports of
that name added; other rows that look the same SHALL NOT count. Nor SHALL an
undone import, nor a file whose rows each carry a value the table takes only
once.

#### Scenario: Next week's file has the same name

- **WHEN** a file has the name of an earlier one, and none of its rows are there
- **THEN** it is imported without a question

#### Scenario: The name was used again before the correction

- **WHEN** a person imports a file, then another one under the same name, then
  the first one with a row corrected
- **THEN** it says when they imported the first one, and asks before adding any
