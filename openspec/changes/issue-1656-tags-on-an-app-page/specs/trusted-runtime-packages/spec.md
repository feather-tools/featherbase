## MODIFIED Requirements

### Requirement: An app's page shows a record's tags as the Admin does

An app's page SHALL be able to show a record's tags with the platform's own component, and declare nothing to do it. The tags it shows and the changes made there SHALL be the same as in the Admin, for any app's Table. A change is offered only where the Table offers tags and the server would take it from this person. Its reads and changes name the version of every app the page was loaded with, so a page from before an upgrade is asked to reload.

#### Scenario: A record's tags are the same on an app's page and in the Admin

```gherkin
Given a Task of the app "other", whose Table offers tags
When the Task is tagged "cold" on the app's page
Then the Admin's form for the Task shows the tag "cold"
When the Task is tagged "fragile" in the Admin
Then the app's page shows "cold" and "fragile"
```

#### Scenario: Someone who may only read a visit tags it on the app's page

```gherkin
Given a visit of the app "visits", tagged "gate"
And a person who may read the visit but not change it
When the person tags the visit "urgent" on the app's page
Then the app's page shows "gate" and "urgent"
When the person removes "gate" there
Then the Admin's form for the visit shows only "urgent"
```

#### Scenario: A Table that does not offer tags shows those it has and takes no more

```gherkin
Given a visit of the app "visits", tagged "gate" before its Table stopped offering tags
When the visit is opened on the app's page
Then the page shows "gate" and no way to add or remove a tag
And the Admin's form for the visit shows the same
```
