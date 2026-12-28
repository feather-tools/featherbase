## ADDED Requirements

### Requirement: Offer the tags already in use

Someone tagging a row SHALL be offered the tags its whole Table already uses, the most used first, each with how many
rows carry it, so that one idea keeps one spelling. The offer and its numbers SHALL cover only rows that person may
read, and leave out retired ones. It SHALL be asked for only when they start to tag, never as the page opens.

#### Scenario: A person is offered only the tags of rows they may read

```gherkin
Given a user who may read only the Tasks they made
And their own Task tagged "Email" and someone else's tagged "Resignation"
When the user asks which tags the Tasks use
Then they are given "Email", on one Task, and nothing of "Resignation"
```
