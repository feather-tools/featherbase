## ADDED Requirements

### Requirement: The record of an import is as private as its rows

The Import Log and the history of file imports SHALL show an import into
protected work only to the person who did it and to people who may see every row
it wrote, as the rows are now. An import that recorded no rows, or some of whose
rows are gone, SHALL be shown only to the person who did it. Administrators
SHALL have no exception.

#### Scenario: A member imports private rows

- **WHEN** a member imports rows that are not shared, and an administrator opens
  the Import Log or asks an agent for it
- **THEN** that import is not there, and the member still finds it

#### Scenario: The rows are shared later

- **WHEN** the member shares every row of that import
- **THEN** the administrators who are members find it in the Import Log

#### Scenario: An administrator asks to delete such an import permanently

- **WHEN** an administrator asks what is left of an import into protected work, or
  asks to delete it permanently
- **THEN** the answer is the one for an import that never was
