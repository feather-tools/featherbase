## MODIFIED Requirements

### Requirement: An app reads and proposes only on Tables it declares and an administrator lists

An app MAY declare base Tables of the instance, another app's included, with the columns it reads and proposes on, and SHALL use only the declared columns. A read SHALL run as the person the app reads for, whose permissions decide it. A job, and a proposal, SHALL use a Table only once it is listed in the app's linked Tables setting. A read SHALL NOT be able to propose or decide.

#### Normative details for the whole requirement

- A read SHALL return only the rows and columns the person may read; a Table they may not read SHALL read as nothing. It SHALL need no linked Tables line.
- A job, which has no person, SHALL read as the app.

#### Scenario: Not listed

- **WHEN** an app's job reads, or an app proposes on, a declared Table an administrator hasn't listed
- **THEN** it is refused

#### Scenario: A column it didn't declare

- **WHEN** an app asks for a column it didn't declare, or proposes on one
- **THEN** it is refused

#### Scenario: A person who may not read the Table

- **WHEN** an app reads a declared, listed Table for someone with no permission to read it
- **THEN** the read returns no rows, and the app is told the Table is not available to them
