# Live updates

## Purpose
An open page, the Admin's or an app's, shows a record or a list as it is now: when someone else changes it, the page reads it again without a reload, and after a dropped connection it catches up. Each person is told only about rows they may read at the moment of each change.

## Requirements

### Requirement: An app's page stays current as the Admin does

An app's page SHALL be able to show a record or a list that is read again on its own when it changes elsewhere, with the platform's own reads and nothing declared. A dropped connection SHALL reconnect and read again what the page shows, so nothing changed meanwhile is missed.

#### Scenario: A Task kept current on an app's page

```gherkin
Given a Task of the app "other" open on the app's page, with its tags
When someone else changes the Task's quantity
Then the page shows the new quantity without a reload
When someone else tags the Task
Then the page shows the tag without a reload
When the page's connection drops and the Task changes meanwhile
Then once the page is connected again it shows the newest quantity
```

### Requirement: A person is told only about rows they may read

The server SHALL decide at each change whether a person may read the row before telling their page about it, so rights changed after the page began to watch count at once. A row shared with someone who may not read its Table SHALL reach them while the share holds, and only that row. View as and signing out SHALL close the connection.

#### Scenario: Read access is lost while watching

- **WHEN** a reader watching a row and its list loses read access to the Table, and the row changes
- **THEN** their page is told nothing

#### Scenario: A share ends while watching

- **WHEN** a person a row is shared with watches it, it changes, then the share ends and it changes again
- **THEN** their page is told about the first change and not the second, and may not watch the Table's other rows or its list

### Requirement: What an app's action changes reaches open pages

Once an app's action or job has saved its changes, the pages showing a list of each Table it changed SHALL be told that the Table changed, and SHALL read again with their own person's rights. The message SHALL NOT say which record changed. An action that is refused or fails SHALL tell nothing.

#### Scenario: An app's action finishes a starred record

- **GIVEN** a person with a starred task open in the sidebar
- **WHEN** someone else finishes the task through an app's action
- **THEN** the person's stars show it finished without a reload

#### Scenario: A person who may read only their own records

- **WHEN** an app's action changes another person's record in a Table of which they read only their own
- **THEN** their page is told that the Table changed, and not which record
