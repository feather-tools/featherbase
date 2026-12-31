## MODIFIED Requirements

### Requirement: A record opens where the user can use it

The record a question, note or decision is about SHALL open on its app's own page, for a System Manager too. Where the app has no page for it, it opens in the Admin for a user who can use the Admin, and its name SHALL be plain text for one who can't.

#### Scenario: Someone without the Admin finds a note they made on a ticket

```gherkin
Given the user can't use the Admin
And has a note on the ticket "Freezer alarm" and one on the errand "Call the electrician", whose table has no page of its own
When the user opens their notes
Then "Freezer alarm" leads to its page in Tickets
And "Call the electrician" is plain text
```

#### Scenario: A System Manager finds a note they made on a ticket

```gherkin
Given a System Manager has a note on the ticket "Freezer alarm"
When they open their notes
Then "Freezer alarm" leads to its page in Tickets
```
