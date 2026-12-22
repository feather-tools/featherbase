## MODIFIED Requirements

### Requirement: A declared sidebar row can be for some roles

A row an app declares in its sidebar MAY name some roles, the app's own or any other. Only someone holding one of
them SHALL see it, in the sidebar and in the command bar.

#### Scenario: A row for leads

- **WHEN** an app declares a Team Board row for its Lead role, and a member without that role opens the app
- **THEN** the member's sidebar and command bar have no Team Board, and a lead's have it

#### Scenario: A row for a role another app gives

- **WHEN** an app declares a row for Store Lead, a role it does not declare itself
- **THEN** the app is accepted, and only people holding Store Lead see the row
