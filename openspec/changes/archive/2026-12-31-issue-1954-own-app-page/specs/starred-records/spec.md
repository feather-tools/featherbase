## MODIFIED Requirements

### Requirement: A starred record opens where the user can use it

On an app's page a starred record SHALL open inside that app, for everyone who may read it. Elsewhere it SHALL open on its app's own page, for a System Manager too. Where the app has no page for it, it opens in the Admin for a user who can use the Admin, and its name SHALL be plain text for one who can't.

#### Scenario: Someone without the Admin opens a starred ticket

```gherkin
Given the user can't use the Admin
And has starred the ticket "Freezer alarm" and the errand "Call the electrician", whose table has no page of its own
When the user opens their starred records
Then "Freezer alarm" leads to its page in Tickets
And "Call the electrician" is plain text
```

#### Scenario: A System Manager opens a starred ticket

```gherkin
Given a System Manager has starred the ticket "Freezer alarm" and the errand "Call the electrician", whose table has no page of its own
When they open their starred records
Then "Freezer alarm" leads to its page in Tickets
And "Call the electrician" leads to its page in the Admin
```

#### Scenario: Open a starred errand while in an app

```gherkin
Given the user can't use the Admin
And has starred the errand "Call the electrician", whose table has no page of its own
When the user opens it from the sidebar of an app
Then the errand is shown, still in that app
```
