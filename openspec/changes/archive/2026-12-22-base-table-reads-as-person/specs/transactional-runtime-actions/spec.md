## MODIFIED Requirements

### Requirement: An app reads and proposes only on Tables it declares and an administrator lists

An app MAY declare base Tables of the instance, another app's included, with the columns it reads and proposes on. It SHALL read and propose on one only when the Table is declared and listed in the app's linked Tables setting, and only the declared columns. These reads SHALL run as the person the app reads for. A read SHALL NOT be able to propose or decide.

#### Normative details for the whole requirement

- A read SHALL return only the rows and columns the person may read; a Table they may not read SHALL read as nothing.
- A job, which has no person, SHALL read as the app.

#### Scenario: Not listed

- **WHEN** an app reads a declared Table an administrator hasn't listed
- **THEN** the read is refused

#### Scenario: A column it didn't declare

- **WHEN** an app asks for a column it didn't declare, or proposes on one
- **THEN** it is refused

#### Scenario: A person who may not read the Table

- **WHEN** an app reads a declared, listed Table for someone with no permission to read it
- **THEN** the read returns no rows, and the app is told the Table is not available to them
