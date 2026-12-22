## ADDED Requirements

### Requirement: A record on an app's page is a link only where the person can open it

A record shown on an app's page SHALL open on the app's own page for it, where the app has one. Otherwise it SHALL open in the Admin for a person who can use the Admin, and for anyone else its name SHALL be plain text.

#### Scenario: Someone who can't use the Admin sees a person's name as plain text

```gherkin
Given Anjali has raised a ticket, everyone may read people, and Anjali can't use the Admin
When Anjali opens the ticket in Tickets
Then the requester's name is plain text
```

#### Scenario: Someone who can use the Admin opens a person from a ticket

```gherkin
Given Anjali has raised a ticket
When a System Manager opens the ticket in Tickets
Then the requester's name opens their record in the Admin
```
