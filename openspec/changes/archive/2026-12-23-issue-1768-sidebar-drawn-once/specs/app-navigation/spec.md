## ADDED Requirements

### Requirement: The sidebar moves an app without loading its page

An app MAY say its page follows its address, as it does on Back and Forward. Every address under that app's root SHALL
then open in the page that is open, as one new step of the browser's history, wherever the sidebar or the command bar
offers it. The page SHALL NOT load again, and the sidebar SHALL keep its elements, scroll position and focus (#1768).

#### Scenario: A row whose address uses a question mark

- **WHEN** someone clicks the row "On Shelves" (`?page=Shelves`) in an app whose page follows its address
- **THEN** the app shows On Shelves without a page load, the row is marked open and keeps the focus, and Back returns to where they were

#### Scenario: A recent page of the same app

- **WHEN** someone chooses a page of the app they are in from Recently Opened or the command bar
- **THEN** the app shows it without a page load

#### Scenario: A record with unsaved changes is open

- **WHEN** someone clicks a row while a record open beside the page holds changes nobody saved
- **THEN** they are asked first, and the app moves only if they leave the record

### Requirement: A click that is not the platform's stays as it is

A click with a modifier key or the middle button SHALL stay the browser's, a click the app has already handled SHALL be
left alone, and a row of an app that has not said its page follows its address SHALL be an ordinary link (#1768).

#### Scenario: An app that says nothing

- **WHEN** someone clicks a row of an app that has not said its page follows its address
- **THEN** the browser follows the link itself

#### Scenario: A new tab

- **WHEN** someone clicks a row with Cmd or Ctrl held
- **THEN** the browser opens it in a new tab, and the page they are on stays where it is

#### Scenario: A new tab from the collapsed sidebar

- **WHEN** someone opens the menu of a folded section and clicks a row in it with Cmd or Ctrl held
- **THEN** the browser opens it in a new tab, as for a row of the open sidebar

### Requirement: An app can say its rows are not known yet

An app SHALL be able to give nothing (`null`) in place of its rows until it knows them. The sidebar SHALL then keep what
it shows: the rows given last, on this page or remembered in this tab. An app that gives an empty list has no rows, and
the sidebar SHALL show none (#1768).

#### Scenario: Rows that wait for data

- **WHEN** an app's page opens again and its counts have not arrived
- **THEN** its sidebar shows the rows it showed last, until the app gives them again

#### Scenario: No rows

- **WHEN** an app gives an empty list of sections
- **THEN** its sidebar shows no rows of the app's

## MODIFIED Requirements

### Requirement: The sidebar holds still between apps

Moving from one Featherbase page to another (an app, another app, the Admin) SHALL be a cross-page view transition
in which the sidebar keeps its place and is not faded. The next page SHALL NOT be painted before its frame is drawn, and
its first painted frame SHALL hold the sidebar as the tab last showed it: the person, the app's rows, and the platform's
own groups. Where the app's page has not placed its sidebar yet, the platform SHALL draw it in its place, and the app's
page SHALL take over that same sidebar. The server's answers then change only what differs, and signing out SHALL
forget what the tab remembers (#1385, #1768).

#### Scenario: Switching apps on a slow connection

- **WHEN** someone moves from Dash to Tickets and the server is slow to answer
- **THEN** Tickets' sidebar shows their account and Tickets' rows from the tab's memory at once

#### Scenario: The app's page is slow to draw

- **WHEN** someone moves to an app they have opened in this tab, and its page has not drawn yet
- **THEN** the sidebar is already in its place, and stays the same sidebar when the app's page arrives

#### Scenario: The dark theme

- **WHEN** someone whose theme is dark moves to an app, and its page has not drawn yet
- **THEN** the window is already dark, sidebar and page alike

#### Scenario: Recently Opened on the next page

- **WHEN** someone moves from an app to the Admin and the server is slow to answer
- **THEN** the Admin's sidebar shows its modules and Recently Opened from the tab's memory at once

#### Scenario: A notice comes after the page

- **WHEN** the Admin shows a health or setup notice once the server has answered
- **THEN** the notice is over the page alone, and nothing in the sidebar moves
