# app-navigation Specification

## Purpose
People move between the applications they can access and Featherbase through
consistent navigation, while keeping each application's own work and selection
state intact.

## Requirements

### Requirement: Change applications from the shared navigation

The user SHALL change between accessible applications and Featherbase through the existing application-name dropdown in every application, Tickets and Dash among them, without a separate administration control or duplicate platform link. Unavailable applications and destinations the user cannot access SHALL NOT be offered. Signing in SHALL still take Dash's reader to Dash.

#### Scenario: Featherbase is a destination alongside the applications

```gherkin
Given the user can open Featherbase, Tickets and Dash
When the user chooses Featherbase from Tickets' application name
Then Featherbase opens
And no separate administration control is offered on Tickets
```

#### Scenario: A reader sees only accessible destinations

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user opens the application choices in Dash
Then Dash, Featherbase and Tickets are offered
```

#### Scenario: Someone with no grant of their own is offered only Tickets

```gherkin
Given the user holds no grant of their own
When the user opens the application choices in Tickets
Then only Tickets is offered
```

#### Scenario: Dash's reader lands in Dash

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user signs in
Then Dash opens
And Featherbase lists only the tables their roles reach
```

### Requirement: Applications share app-focused navigation

Every application SHALL use one app-focused sidebar with Featherbase's shared navigation presentation rather than competing platform menus, and keep its own navigation there. Tickets SHALL retain its ticket views; Dash SHALL retain its store selection alongside the application choice and its report destination in the shared navigation.

#### Scenario: Tickets keeps its ticket views

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
And the user has raised a ticket titled Count the blue shirts
When the user opens My Requests through the shared navigation
Then the ticket Count the blue shirts is shown
And the shared navigation identifies My Requests as current
```

#### Scenario: Dash keeps the selected store

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
And the user has selected Lakeside in Dash
When the user opens the report through the shared navigation
Then Lakeside remains selected
And Dash shows the report state for Lakeside
```

### Requirement: Every page shares one sidebar chrome

Featherbase Admin, the account pages and every app SHALL share one chrome, the sidebar, with no top bar beside it on a wide window. Its top SHALL hold the application switcher and its foot the account. Every sidebar SHALL collapse to a rail of its icons by its own control or `Ctrl+B` / `Cmd+B`, never while the user types in a field, remembered for the person across applications and devices. At phone width it SHALL be a drawer opened from a slim header holding only its menu button.

#### Scenario: The sidebar collapses the same way in every application

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user presses Ctrl+B in Tickets
Then Tickets' navigation shows only its icons
When the user opens Dash
Then Dash's navigation shows only its icons too
When the user expands the sidebar from the sidebar itself
Then Dash's navigation is shown in full
```

#### Scenario: Typing keeps the shortcut for the field

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user presses Ctrl+B while typing in Tickets' search
Then Tickets' navigation stays shown
```

#### Scenario: The account pages carry the application switcher

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
When the user opens Sign-in methods from Dash's account menu
Then the application name shows Featherbase
And Tickets and Dash are offered beside it
```

#### Scenario: The account pages on Dash's own address

```gherkin
Given the user is a Dash reader who can open Tickets, Dash and Featherbase
And Dash has an address of its own
When the user opens Sign-in methods from Dash's account menu on that address
Then the application name shows Dash
And Tickets is offered beside it
```

### Requirement: An address nothing answers says so

An address the server cannot open as an app SHALL lead to the shared page that
says nothing is available there. Signed in, it is the message in the white
panel of the person's own frame; signed out, the page alone. The address is
repeated as text only. That an app is turned off is said only to someone who
could use it; signed out, or without access, nothing tells whether an app
exists. The page offers one way forward (#1328).

#### Scenario: A mistyped address

- **WHEN** an administrator opens `/equipment/`
- **THEN** the page reads "Nothing Is Available at /equipment/" with "Go to Featherbase", in the sidebar's frame

#### Scenario: An app that is turned off

- **WHEN** an administrator opens a turned-off app's address
- **THEN** the page reads "<App> Is Turned Off" and asks them to ask their System Manager

#### Scenario: Signed out

- **WHEN** someone signed out opens a turned-off app's address
- **THEN** the page reads "Nothing Is Available at" that address, with no frame, exactly as for an address no app has

### Requirement: Every page offers Search or Command

Every signed-in page with a sidebar, the Admin's and every app's, SHALL offer the same Search or Command field at the top of its sidebar, opened by the same ⌘K / Ctrl+K (never with Shift, which is View As). The command bar SHALL offer only what the viewer can open: someone who cannot use the Admin finds their apps, the apps' tabs and their account pages, and no Table, record or Admin page (#1385).

#### Scenario: An app's page

- **WHEN** someone who can use the Admin presses Ctrl+K on an app's page and types a Table's name
- **THEN** the command bar opens and lists that Table

#### Scenario: Someone who cannot use the Admin

- **WHEN** someone who can open only an app searches the command bar for that app
- **THEN** it lists the app and their account pages, and no Table or Admin page

#### Scenario: View As keeps its key

- **WHEN** someone presses Ctrl+Shift+K
- **THEN** the command bar stays closed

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

### Requirement: An app gives its sidebar rows as data

An app SHALL give its own sidebar rows as data, never markup: fixed sections in its manifest's `sidebar`, and
changing rows through one runtime call. The platform SHALL draw both above its defaults, marking the open row, and
nothing an app puts inside the sidebar element (#1385). A manifest SHALL NOT name a row after a platform piece; a row
given at run time SHALL be drawn whatever its name (#1830). A row going to another site SHALL never be drawn.

#### Scenario: Declared rows open under the app

- **WHEN** an app's manifest declares a row whose address is `#jobs`
- **THEN** its sidebar shows that row, linking to `#jobs` on the app's own page

#### Scenario: Rows given at run time

- **WHEN** an app's page gives a row with a count of 12 and names it the open one
- **THEN** its sidebar shows the row with 12 beside it, marked as the open page, and in the rail the count is a badge on its icon

#### Scenario: A section that folds

- **WHEN** an app gives a section with its own icon, and the sidebar is collapsed to a rail
- **THEN** the section is that one icon, whose menu lists its rows

#### Scenario: A copy of a default piece

- **WHEN** an app's manifest names a row Recently Opened
- **THEN** Featherbase refuses the app when it is found, saying the row is one of the platform's own pieces

#### Scenario: A project people called Help

- **WHEN** an app's page gives a row for a project named Help
- **THEN** its sidebar shows that row, the command bar finds it, and choosing it opens the project
- **AND** the platform's own Help still opens the platform's help

### Requirement: Every sidebar reads in Title Case

Every section title and row label in a sidebar SHALL read in Title Case, "and" as "&", the words an app's data gives
included (#1385).

#### Scenario: Words from the app's data

- **WHEN** an app gives a row named "Access request" in a section titled "ticket types"
- **THEN** its sidebar shows the row as "Access Request" under "Ticket Types"

### Requirement: The command bar opens pages inside an app

The command bar SHALL list each row an app declares in its sidebar, its nested rows too, as a page of that app,
for anyone who can open the app, on every page. On an app's page it SHALL also list the rows that app gives its
sidebar there. Choosing one SHALL open that page of the app (#1385).

#### Scenario: A declared page from anywhere

- **WHEN** someone who can open Dash types "Your Sections" in the command bar on another app's page
- **THEN** it lists "Dash — Your Sections", and choosing it opens Dash's Your Sections page

#### Scenario: A row the app's page gives

- **WHEN** someone on Tickets' page types the name of a ticket type Tickets lists in its sidebar
- **THEN** the command bar lists that type's page, and choosing it opens that type's tickets in Tickets

### Requirement: A declared sidebar row can be for some roles

A row an app declares in its sidebar MAY name some roles, the app's own or any other. Only someone holding one of
them SHALL see it, in the sidebar and in the command bar.

#### Scenario: A row for leads

- **WHEN** an app declares a Team Board row for its Lead role, and a member without that role opens the app
- **THEN** the member's sidebar and command bar have no Team Board, and a lead's have it

#### Scenario: A row for a role another app gives

- **WHEN** an app declares a row for Store Lead, a role it does not declare itself
- **THEN** the app is accepted, and only people holding Store Lead see the row

### Requirement: The sidebar holds still between apps

Moving from one Featherbase page to another (an app, another app, the Admin) SHALL be a cross-page view transition
in which the sidebar keeps its place and is not faded. The next page's first painted frame SHALL hold the sidebar as the
tab last showed it, whether or not the app has drawn its page yet, and the app's page SHALL take over that same sidebar.
The server's answers then change only what differs. Signing out SHALL forget what the tab remembers (#1385, #1768).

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

### Requirement: The open row and counts read quietly

On an app's page the open row SHALL wear the app's own colour. A count of zero SHALL not be drawn. An item with
more than eight nested rows SHALL show the first eight and the open one, then Show More (#1385).

#### Scenario: Twelve nested rows

- **WHEN** an app lists twelve rows under one of its sidebar items
- **THEN** the sidebar shows eight, and Show 4 More shows the rest

### Requirement: An app's pages are recent places

On an app's page the platform SHALL record the page the app's open sidebar rows name, with nothing declared by the app: the rows' words, the app's title and the row's address. It SHALL stay one entry, under its newest name and with all its visits, when a row's address or name changes. Pages several rows name, or that share the app's bare address, SHALL stay apart. A page no row names SHALL NOT be recorded. Recently Opened, Frequent and the command bar SHALL offer it (#1549, #1946).

#### Scenario: An app's page is recorded

- **WHEN** someone opens an app page that the app's sidebar row "Notes" names
- **THEN** Recently Opened lists Notes, and choosing it opens that page in that app

#### Scenario: Several open rows

- **WHEN** someone opens an app page on which two sidebar rows are open, "All Tickets" and the type "Backfill"
- **THEN** Recently Opened lists one place, "All Tickets · Backfill", which opens that page

#### Scenario: Frequent counts an app's page

- **WHEN** someone has opened an app's page twice and five other places since
- **THEN** Frequent lists the page

#### Scenario: A page no sidebar row names

- **WHEN** someone opens an app page that no sidebar row names
- **THEN** nothing is added to Recently Opened

#### Scenario: A renamed page

```gherkin
Given Asha often opens the project "Shop Move", which an app's sidebar lists
When the project is renamed "Shop Move 2027" and she opens it again
Then Recently Opened, Frequent and the command bar list it once, as "Shop Move 2027", with all her visits
```

### Requirement: A record opened inside an app is a recent place

A record a person opens on the app's own page SHALL be recorded, by its link or by its row in a shared list, under its identity in the Admin. One a list opens by itself SHALL NOT be. A record SHALL have one entry. On an app's page it SHALL open inside that app; elsewhere, on the page it was last opened on, else on its app's own page, else in the Admin for someone who can use it. A link to the Admin or another site is left alone. One without a title SHALL have the name its link showed (#1549).

#### Scenario: A record opened inside an app

- **WHEN** someone clicks a record link that opens the record on the app's own page
- **THEN** Recently Opened lists the record by its title, and choosing it opens the app's page for it

#### Scenario: A record only the app shows

- **WHEN** someone clicks the link of a record that only the app lets them read
- **THEN** Recently Opened lists it under the name the link showed

#### Scenario: One entry per record

- **WHEN** someone opens a record in the Admin, then clicks its link inside an app
- **THEN** Recently Opened has one entry for the record, which opens the app's page for it

#### Scenario: A record opened by its row in a list

```gherkin
Given someone is on an app page with a list
When they click a row and its record opens beside the list
Then Recently Opened lists the record by its title, and choosing it opens the app's page for it
```

#### Scenario: A ticket last opened in the Admin

```gherkin
Given a System Manager last opened the ticket "Freezer alarm" in the Admin
When they look for it in Recently Opened, away from any app
Then it leads to its page in Tickets
```

### Requirement: A recent place is offered only where the person may open it

Recently Opened, Frequent and the command bar's recents SHALL offer an Admin address only to someone who can use the Admin, and an app's page or record only while the person can still open that app. A place the person may no longer open SHALL drop out, never shown as a dead link (#1549).

#### Scenario: Only places the person may open

- **WHEN** someone who cannot use the Admin has an Admin address and a page of an app they can no longer open in their history
- **THEN** Recently Opened and the command bar list neither, only the app pages and records they may open

### Requirement: Opening a record keeps the person in the app

A record shown on an app's page SHALL open on the app's own page for it, where the app has one. Otherwise it SHALL open inside the app the person is in, whoever made its Table, with what they were looking at still there; from a dialog that covers the page, in a new tab of that app. An app declares nothing for this.

#### Scenario: Open a person from a ticket

```gherkin
Given Anjali has raised a ticket, and a System Manager is reading it in Tickets
When the System Manager opens Anjali's name
Then Anjali's record is shown
And the System Manager is still in Tickets, with the ticket as it was
```

#### Scenario: Close the record

```gherkin
Given a System Manager has opened Anjali's record from her ticket in Tickets
When they close the record
Then only the ticket is shown
And the keyboard is back on Anjali's name
```

### Requirement: Only a person's permissions decide whether a record opens

A record's name on an app's page SHALL be a link for everyone who may read the record, whether or not they can use the Admin. For anyone else it SHALL be plain text. An opened record shows only what the person may read.

#### Scenario: Someone who can't use the Admin opens a person from a ticket

```gherkin
Given Anjali has raised a ticket, everyone may read people, and Anjali can't use the Admin
When Anjali opens her own name from the ticket in Tickets
Then her record is shown, still in Tickets
And nothing there leads to the Admin
```

#### Scenario: Someone who may not read people sees a name as plain text

```gherkin
Given Anjali has raised a ticket, and may not read people
When Anjali opens the ticket in Tickets
Then the requester's name is plain text
```

#### Scenario: A link from a colleague to a record the person may not read

```gherkin
Given Anjali may not read people
When Anjali follows a colleague's link to a person's record in Tickets
Then she is told she can't see the record, and not whose it is
```

### Requirement: Follow a record's links and come back

A record opened from another record SHALL take its place, still inside the app, and the person SHALL be able to go back one record at a time, with the browser's own Back too.

#### Scenario: From one person's record to another and back

```gherkin
Given Anjali's record says Bala's replaced it, and a System Manager has opened it from her ticket in Tickets
When they open Bala's record from Anjali's
Then Bala's record is shown, still in Tickets
When they go back
Then Anjali's record is shown
When they go back with the browser
Then only the ticket is shown
```

### Requirement: Give the record the whole page

The user SHALL be able to give an open record the app's whole page, with the app's own navigation still there. Going back returns them to where they were.

#### Scenario: Read a person on the whole page

```gherkin
Given a System Manager has opened Anjali's record from her ticket in Tickets
When they give the record the whole page
Then Anjali's record has the page, still in Tickets
When they go back
Then the ticket is shown as it was
```

### Requirement: An open record has an address

An open record SHALL stay open when the page is loaded again, and its address SHALL open the same record in the same app for anyone who may read it. A new tab or window opens the same address.

#### Scenario: Load the page again

```gherkin
Given a System Manager has opened Anjali's record from her ticket in Tickets
When they load the page again
Then Anjali's record is still open beside her ticket
```

### Requirement: Change an open record only with the right to

The user SHALL be able to change an open record in place only if they may change it. Leaving with changes not saved SHALL ask first.

#### Scenario: Correct a store's phone number

```gherkin
Given the store "Lakeside" is open in an app, and the user may change stores
When they correct its phone number and save
Then the store has the new number
```

#### Scenario: Someone who may only read the store

```gherkin
Given the store "Lakeside" is open in an app, and the user may only read stores
When they look for a way to change it
Then there is none
```

### Requirement: The platform's own links keep the person in the app

On an app's page, a record chosen in the platform's search, Recently Opened or Starred SHALL open inside that app.

#### Scenario: Open a record from the search

```gherkin
Given a System Manager is in Tickets
When they search for "Lakeside" and choose the store
Then the store's record is shown, still in Tickets
```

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

### Requirement: A record opens on its app's own page

Off an app's page, a record found by search, a star, Recently Opened, a question or a comment SHALL open on the own page of the app its Table belongs to, for everyone who may open that app, a System Manager included. Where the app has no page for it, is switched off, or is closed to the person, the Admin's address SHALL be used, for someone who can use the Admin.

#### Scenario: A System Manager finds a ticket by search

```gherkin
Given the ticket "Freezer alarm"
When a System Manager searches the Admin for "Freezer"
Then the result leads to its page in Tickets
```

### Requirement: An app that only shows a record is not where it opens for a System Manager

A record whose Table is not the app's own, such as a person, SHALL open in the Admin for a System Manager though an app has a page for it, and on that page for anyone else who may open the app.

#### Scenario: A person an app also shows

- **WHEN** a System Manager opens a starred person, and an app they can open has a page for people
- **THEN** the person's page in the Admin opens

### Requirement: The Admin's address of a record goes on to the app's page

The Admin's address of a record that has a page in its own app, opened from outside the Admin (pasted, in an email, in a comment), SHALL go on to that page before the Admin's form is drawn, taking its place in the browser's history. For someone who can use the Admin, the address of a missing or retired record SHALL stay, as SHALL one that asks for what only the Admin shows, such as a tab of the form, one that comes back at once, and any while the server doesn't answer.

#### Scenario: A pasted Admin address

```gherkin
Given the ticket "Freezer alarm"
When someone who may open Tickets opens its Admin address from outside the Admin
Then they are on its page in Tickets, and the Admin's address is not left in the browser's history
```

#### Scenario Outline: The Admin's page shows where there is no app's page to open

```gherkin
Given a record in <case>
When a System Manager opens its Admin address from outside the Admin
Then the Admin's page for it shows, with no error
Examples:
  | case                                  |
  | a Table whose app has no page for it  |
  | an app the person may not open        |
```

#### Scenario: The app's page sends the person back at once

```gherkin
Given an app whose page for a record leads straight back to its Admin address
When someone opens that address
Then the Admin's page for it shows, and they are sent nowhere again
```

#### Scenario Outline: A record the app would not show

```gherkin
Given the Admin's address of <record>
When a System Manager opens it from outside the Admin
Then they stay in the Admin, which says <words>
Examples:
  | record                         | words              |
  | a ticket that is retired       | it is retired      |
  | a ticket that does not exist   | it is not there    |
```

#### Scenario: The same link twice, without the Admin

```gherkin
Given someone who can't use the Admin has the Admin's address of their ticket
When they open it twice in a few seconds
Then they are on the ticket's page in Tickets both times
```

#### Scenario: The server does not answer

```gherkin
Given a server that never says which apps the person may open
When a System Manager opens the Admin's address of a ticket from outside the Admin
Then the Admin's page for it shows
```

### Requirement: The Admin stays reachable on purpose

Someone working in the Admin SHALL stay there: a row of the Admin's own list, a link on its pages to another record, the same opened in a new tab, a reload, Back and Forward all show the Admin's page. A copied Admin address is one from outside. An app's page SHALL be able to offer Open in Featherbase on its records, to someone who can use the Admin, and it leads to the Admin's page and stays there.

#### Scenario: A row of the Admin's own list

```gherkin
Given a System Manager is on the Admin's list of tickets
When they click the ticket "Freezer alarm"
Then its page in the Admin shows
And it still does when they load the page again
```

#### Scenario: Open in Featherbase from a ticket

```gherkin
Given a System Manager is on the page of the ticket "Freezer alarm" in Tickets
When they choose Open in Featherbase
Then the Admin's page for it shows, and stays
```

#### Scenario: Open in Featherbase is not offered without the Admin

```gherkin
Given someone who can't use the Admin is on the page of their ticket in Tickets
Then Open in Featherbase is not offered
```
