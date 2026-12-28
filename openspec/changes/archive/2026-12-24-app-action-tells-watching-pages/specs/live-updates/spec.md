## ADDED Requirements

### Requirement: What an app's action changes reaches open pages

Once an app's action or job has saved its changes, the pages showing a list of each Table it changed SHALL be told that the Table changed, and SHALL read again with their own person's rights. The message SHALL NOT say which record changed. An action that is refused or fails SHALL tell nothing.

#### Scenario: An app's action finishes a starred record

- **GIVEN** a person with a starred task open in the sidebar
- **WHEN** someone else finishes the task through an app's action
- **THEN** the person's stars show it finished without a reload

#### Scenario: A person who may read only their own records

- **WHEN** an app's action changes another person's record in a Table of which they read only their own
- **THEN** their page is told that the Table changed, and not which record
