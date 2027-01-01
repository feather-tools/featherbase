## ADDED Requirements

### Requirement: The first comment can make its record

An app's page SHALL be able to show the comments and history of a record that is made only when somebody first comments. Looking at it SHALL make nothing. The first comment, or naming or asking a person while writing it, SHALL make the record. Words that were refused SHALL stay in the box, and the next try SHALL use the record already made.

#### Scenario: The first comment on something nobody has spoken about

```gherkin
Given a page that shows a forecast nobody has commented on
When Asha opens it
Then she sees the box to write in, and no record is made
When she writes "Stock is late"
Then the record is made, with her comment on it
```
