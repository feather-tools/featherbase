## ADDED Requirements

### Requirement: A package's page stars its own records

A package's page SHALL be able to show the user's star on its records with the platform's own component, and declare nothing to do it. It is the same star as in the Admin, and changing it there changes the sidebar of the same page at once.

#### Scenario: Star a ticket in Tickets

```gherkin
Given the ticket "Freezer alarm" in the user's list in Tickets
When the user stars it there
Then the ticket's row and its page in Tickets both show it as starred
And "Freezer alarm" is among the user's starred records
```

### Requirement: A starred record opens where the user can use it

A starred record SHALL open in the Admin for a System Manager, and on its app's own page for everyone else. Where the app has no page for it, it opens in the Admin for a user who can use the Admin, and its name SHALL be plain text for one who can't.

#### Scenario: Someone without the Admin opens a starred ticket

```gherkin
Given the user can't use the Admin
And has starred the ticket "Freezer alarm" and the errand "Call the electrician", whose table has no page of its own
When the user opens their starred records
Then "Freezer alarm" leads to its page in Tickets
And "Call the electrician" is plain text
```
