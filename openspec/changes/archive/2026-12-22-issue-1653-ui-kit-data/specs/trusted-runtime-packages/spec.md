## ADDED Requirements

### Requirement: A package's page shows a record's tags as the Admin does

A package's page SHALL be able to show a record's tags with the platform's own component, and declare nothing to do it. The tags it shows and the changes made there SHALL be the same as in the Admin, for any app's Table. Its reads and changes name the version of every app the page was loaded with, so a page from before an upgrade is asked to reload.

#### Scenario: A record's tags are the same on a package's page and in the Admin

```gherkin
Given a Task of the app "other", whose Table offers tags
When the Task is tagged "cold" on the app's page
Then the Admin's form for the Task shows the tag "cold"
When the Task is tagged "fragile" in the Admin
Then the app's page shows "cold" and "fragile"
```
