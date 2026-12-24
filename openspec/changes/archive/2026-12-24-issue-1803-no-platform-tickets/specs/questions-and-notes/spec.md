# Questions and notes

## MODIFIED Requirements

### Requirement: A record opens where the user can use it

The record a question, note or decision is about SHALL open in the Admin for a System Manager, and on its app's own page for everyone else. Where the app has no page for it, it opens in the Admin for a user who can use the Admin, and its name SHALL be plain text for one who can't.

#### Scenario: Someone without the Admin finds a note they made on a repair

```gherkin
Given the user can't use the Admin
And has a note on the repair "Freezer alarm" and one on the errand "Call the electrician", whose table has no page of its own
When the user opens their notes
Then "Freezer alarm" leads to its page in Repairs
And "Call the electrician" is plain text
```
