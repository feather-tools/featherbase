## MODIFIED Requirements

### Requirement: A record opened inside an app is a recent place

A click on a record link that opens on the app's own page SHALL record that record, under the identity the Admin gives it. A record SHALL have one entry. On an app's page it SHALL open inside that app; elsewhere, on the app's page it was last opened on, else on its app's own page, else in the Admin for someone who can use it. A link to the Admin or another site SHALL be left to where it goes. A record the server gives no title SHALL be listed under the name its link showed (#1549).

#### Scenario: A record opened inside an app

- **WHEN** someone clicks a record link that opens the record on the app's own page
- **THEN** Recently Opened lists the record by its title, and choosing it opens the app's page for it

#### Scenario: A record only the app shows

- **WHEN** someone clicks the link of a record that only the app lets them read
- **THEN** Recently Opened lists it under the name the link showed

#### Scenario: One entry per record

- **WHEN** someone opens a record in the Admin, then clicks its link inside an app
- **THEN** Recently Opened has one entry for the record, which opens the app's page for it

#### Scenario: A ticket last opened in the Admin

```gherkin
Given a System Manager last opened the ticket "Freezer alarm" in the Admin
When they look for it in Recently Opened, away from any app
Then it leads to its page in Tickets
```

## ADDED Requirements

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

The Admin's address of a record that has a page in its own app, opened from outside the Admin (pasted, in an email, in a comment), SHALL go on to that page before the Admin's form is drawn, taking its place in the browser's history. An address that asks for what only the Admin shows, such as a tab of the form, SHALL stay. Never SHALL a person be sent back and forth: an address that comes back at once shows the Admin's page.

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
