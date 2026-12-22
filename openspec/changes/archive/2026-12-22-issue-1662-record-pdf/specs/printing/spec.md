## ADDED Requirements

### Requirement: A package's page offers a record's PDF as the Admin does

A package's page SHALL be able to offer a record's PDF with the platform's own button, and declare nothing to do it. The PDF SHALL be laid out by the Table's print format and hold only what the person may read, as the Admin's does; a record the person may not read is refused, and the page says so.

#### Scenario: A record's PDF from a package's page

```gherkin
Given a Task of the app "other" with a restricted cost, and a default print format for Tasks
When someone who may read Tasks, but not their cost, downloads the Task's PDF on the app's page
Then the PDF is laid out by the default print format and carries the Task's values
And the PDF does not carry the cost
When someone who may not read Tasks asks for the Task's PDF on the app's page
Then the page says the PDF could not be made, in the platform's words
```
