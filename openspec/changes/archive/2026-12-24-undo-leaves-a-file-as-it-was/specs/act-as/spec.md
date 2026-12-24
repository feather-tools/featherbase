## ADDED Requirements

### Requirement: Undo leaves a file as open or closed as it was
When undoing a session puts a file back in the column it was in, the file SHALL be open to the people it was open to before the session, and to nobody else, whoever undoes the session.

#### Scenario: Undone by someone who may not read the restricted column

- **WHEN** Priya, acting as a manager, moved a file from a photo column to a payslip column she may not read herself, and undoes the session
- **THEN** people who may read the photo column can open the file again

#### Scenario: A file that was closed before

- **WHEN** the file in the photo column was a payslip, closed to people who may not read payslips, before the session moved it
- **THEN** it is closed to them again after the undo, also when a System Manager undoes it
