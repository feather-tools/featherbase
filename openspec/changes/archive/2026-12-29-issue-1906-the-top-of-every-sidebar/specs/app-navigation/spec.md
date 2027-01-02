## ADDED Requirements

### Requirement: The top of every sidebar is the person's

At its top every sidebar SHALL show what the user starred, opened lately and opens often, the same in the Admin and in every app, before the app's own rows. It SHALL cover every app they use, or only the one they are in, whichever they chose last on any page; in one app, places opened elsewhere SHALL NOT push that app's own out. A page of another app SHALL say which app it is in. Recently Opened SHALL fold to one line, and stay as the user left it.

#### Scenario: A page of another app

```gherkin
Given Asha has opened the page "Shelves" of the app Pantry
When she opens a page of another app
Then its sidebar lists "Shelves" under Recently Opened, with the name Pantry
```

#### Scenario: Only this app

```gherkin
Given Asha has starred a record in each of two places, and has opened many pages of Pantry since the last one in this app
When she chooses "This App"
Then Recently Opened lists this app's pages, and Starred counts its records alone
And the next page she opens, in the Admin, does the same for the Admin
```

#### Scenario: Fold what was opened lately

```gherkin
Given Recently Opened lists a page
When Asha folds it
Then it is one line, and still is on the next page
```

## MODIFIED Requirements

### Requirement: Every sidebar carries the platform's defaults

The Admin's sidebar, the account pages' and every app's SHALL carry the platform's defaults, drawn by the platform, each opening by address. No app SHALL hide them. Everyone signed in SHALL get Recently Opened and Frequent. Only someone who can use the Admin SHALL get the bell and Saved Views; for anyone else the page SHALL ask for neither (#1385, #1549).

#### Scenario: Recently Opened on an app's page

```gherkin
Given someone who can use the Admin has opened a Table
When they open an app's page
Then its sidebar lists that Table under Recently Opened, above the app's own rows
And choosing it loads the Table's page
```

#### Scenario: No defaults without the Admin

```gherkin
Given someone who can open only an app
When they open its page
Then its sidebar has no bell and no Saved Views, and the page asks for neither
```

#### Scenario: Recently Opened without the Admin

```gherkin
Given someone who can open only an app
When they open one of its pages that a sidebar row names
Then the app's sidebar lists that page under Recently Opened
```
