## REMOVED Requirements

### Requirement: Using an app does not open the administration

**Reason**: ADR 0030: a package's Tables are Tables like any other; whether a person may open the administration is decided by their grants, not by which package made the Table.
**Migration**: None. A person whose only grant is on a package's Tables now opens the administration and finds those Tables there; the package keeps working for them as before.

## ADDED Requirements

### Requirement: An app's tables open the administration like any table's

A grant to read an installed app's tables SHALL count towards the administration as a grant on any other
table does, whether or not the app has pages of its own. Until modules replace it, signing in SHALL still
send a person whose own roles reach only an app with pages of its own (its tables, its read-only copies, or
grants the app ships) to that app, handed to its address where it has one; the administration stays open to them when they choose it.

#### Scenario: A store manager who reads Dash's tables

```gherkin
Given a store manager whose only grant is to read Dash's own tables
When the user opens the administration
Then it opens
And Dash's tables are listed there
And Dash still opens for the user
```

#### Scenario: Signing in still takes Dash's reader to Dash

- **WHEN** a store manager whose own roles reach only Dash's tables signs in
- **THEN** Dash opens, and the user can still open the administration from it
- **AND** once they hold a grant of their own, not one an app ships, on one of the instance's own tables, signing in leaves them in the administration

#### Scenario: A manager who also reads an instance table

```gherkin
Given a store manager whose only grant is to read Dash's own tables
And the user is also given a grant to read one of the instance's own tables
When the user opens the administration
Then it opens
And Dash's tables are listed beside that one
```

#### Scenario: A clerk of an app without pages of its own

```gherkin
Given an installed app that has no pages of its own
And a clerk whose only grant is on that app's tables
When the user signs in
Then the user can open the administration
And the user can use that app's tables there
```
