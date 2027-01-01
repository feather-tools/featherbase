# App Navigation

## MODIFIED Requirements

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
  | a ticket that is deleted       | it is deleted      |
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
