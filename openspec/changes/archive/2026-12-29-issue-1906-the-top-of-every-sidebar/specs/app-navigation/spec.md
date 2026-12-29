## ADDED Requirements

### Requirement: The top of every sidebar is the person's

At its top every sidebar SHALL show what the user starred, opened lately and opens often, the same in the Admin and in every app, before the app's own rows. It SHALL cover every app they use, or only the one they are in, whichever they chose last on any page; in one app, places opened elsewhere SHALL NOT push that app's own out. A page of another app SHALL say which app it is in. Recently Opened SHALL fold to one line, and stay as the user left it.

#### Scenario: A page of another app

- **WHEN** someone opens a page of one app, then a page of another
- **THEN** the sidebar of the second lists the first under Recently Opened, with the name of its app

#### Scenario: Only this app

- **WHEN** someone who has opened many pages elsewhere since chooses This App
- **THEN** Recently Opened lists the pages of the app they are in, and Starred counts its records alone
- **AND** the next page they open, in any app or the Admin, does the same for where it is

#### Scenario: Fold what was opened lately

- **WHEN** someone folds Recently Opened
- **THEN** it is one line, and still is on the next page

## MODIFIED Requirements

### Requirement: Every sidebar carries the platform's defaults

The Admin's sidebar, the account pages' and every app's SHALL carry the platform's defaults, drawn by the platform, each opening by address. No app SHALL hide them. Everyone signed in SHALL get Recently Opened and Frequent. Only someone who can use the Admin SHALL get the bell and Saved Views; for anyone else the page SHALL ask for neither (#1385, #1549).

#### Scenario: Recently Opened on an app's page

- **WHEN** someone who can use the Admin opens a Table, then an app's page
- **THEN** the app's sidebar lists that Table under Recently Opened, and choosing it loads the Table's page

#### Scenario: No defaults without the Admin

- **WHEN** someone who can open only an app opens its page
- **THEN** its sidebar has no bell and no Saved Views, and the page asks for neither

#### Scenario: Recently Opened without the Admin

- **WHEN** someone who can open only an app opens one of its pages that a sidebar row names
- **THEN** the app's sidebar lists that page under Recently Opened
