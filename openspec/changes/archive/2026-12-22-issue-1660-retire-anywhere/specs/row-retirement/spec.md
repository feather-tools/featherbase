## ADDED Requirements

### Requirement: Retiring and reactivating work on any package's page

A package's page SHALL be able to show a record's retirement as the Admin does: that it is
retired, by whom, when and why, with a way to retire it that asks for the reason and a way to
reactivate it. The package SHALL declare nothing for it. What is done on the package's page SHALL
show in the Admin and in the record's history, and the other way round.

#### Scenario: A task is retired on its app's page and reactivated in the Admin

```gherkin
Given an app whose page shows a task's retirement
When the user retires the task on the app's page because "Entered twice"
Then the app's page shows the task is retired because "Entered twice"
And the Admin's form for the task shows it is retired because "Entered twice"
When the user reactivates the task in the Admin
Then the app's page shows the task in use
And the task's history shows the retirement with its reason, then the reactivation
```

#### Scenario: A task is retired in the Admin and reactivated on its app's page

```gherkin
Given an app whose page shows a task's retirement
And the task is retired in the Admin because "Out of season"
When the user reactivates the task on the app's page
Then the Admin's form for the task shows it in use
And the task's history shows the retirement with its reason, then the reactivation
```

### Requirement: Retiring and reactivating are offered only where they would be accepted

A screen SHALL offer to retire or reactivate a record only when the platform says this person may
do so to this record. A record that an app declares, or that the settings file holds, SHALL offer
neither. A refusal SHALL be shown in the platform's words.

#### Scenario: A reader on the app's page

- **WHEN** Meena, who may only read tasks, opens a retired task on its app's page
- **THEN** she sees who retired it, when and why
- **AND** she is not offered to reactivate it

#### Scenario: A reason the app declares

- **WHEN** a System Manager opens a record its app declares
- **THEN** retiring it is not offered
