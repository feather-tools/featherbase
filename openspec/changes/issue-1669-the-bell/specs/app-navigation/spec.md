# App Navigation

## REMOVED Requirements

### Requirement: Every sidebar carries the platform's defaults

**Reason**: Only someone who could use the Admin got the bell. Replaced by "The platform's defaults are in every sidebar" (#1669).
**Migration**: None.

## ADDED Requirements

### Requirement: The platform's defaults are in every sidebar

The Admin's sidebar, the account pages' and every app's SHALL carry the platform's defaults, in an app drawn by the platform below the app's own rows, each opening by address. No app SHALL hide them. Everyone signed in SHALL get the bell, Recently Opened and Frequent. Only someone who can use the Admin SHALL get Saved Views; for anyone else the page SHALL not ask for them (#1385, #1549, #1669).

#### Scenario: Recently Opened on an app's page

- **WHEN** someone who can use the Admin opens a Table, then an app's page
- **THEN** the app's sidebar lists that Table under Recently Opened, and choosing it loads the Table's page

#### Scenario: Saved Views need the Admin

- **WHEN** someone who can open only an app opens its page
- **THEN** its sidebar has the bell and no Saved Views, and the page does not ask for them

#### Scenario: Recently Opened without the Admin

- **WHEN** someone who can open only an app opens one of its pages that a sidebar row names
- **THEN** the app's sidebar lists that page under Recently Opened
