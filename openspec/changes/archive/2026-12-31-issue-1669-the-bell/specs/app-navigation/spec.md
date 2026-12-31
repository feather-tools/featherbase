# App Navigation

## REMOVED Requirements

### Requirement: Every sidebar carries the platform's defaults

**Reason**: Only someone who could use the Admin got the bell. Replaced by "The platform's defaults are in every sidebar" (#1669).
**Migration**: None.

## ADDED Requirements

### Requirement: The platform's defaults are in every sidebar

The Admin's sidebar, the account pages' and every app's SHALL carry the platform's defaults, drawn by the platform, each opening by address. No app SHALL hide them. Everyone signed in SHALL get the bell, Recently Opened and Frequent. Only someone who can use the Admin SHALL get Saved Views; for anyone else the page SHALL not ask for them (#1385, #1549, #1669).

#### Scenario: Recently Opened on an app's page

```gherkin
Given someone who can use the Admin has opened a Table
When they open an app's page
Then its sidebar lists that Table under Recently Opened, above the app's own rows
And choosing it loads the Table's page
```

#### Scenario: Saved Views need the Admin

```gherkin
Given someone who can open only an app
When they open its page
Then its sidebar has the bell and no Saved Views, and the page does not ask for them
```

#### Scenario: Recently Opened without the Admin

```gherkin
Given someone who can open only an app
When they open one of its pages that a sidebar row names
Then the app's sidebar lists that page under Recently Opened
```
