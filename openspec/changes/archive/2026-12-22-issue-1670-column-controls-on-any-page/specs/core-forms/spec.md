## ADDED Requirements

### Requirement: A package's page places the field for any column, as the Admin's form draws it

A package's page SHALL be able to place the platform's own field for any column of a Table, and naming the Table and the column is enough. The field SHALL show the column's label, a mark when it is required, its description, the control for the column's type and the error the server gave it. A read-only column SHALL be shown and not changeable.

#### Scenario: A visit's date, kind and whether it's done are set on the app's page

```gherkin
Given the app "visits" with the visit "VIS-1"
And a visit planner on the app's page for the visit "VIS-1"
When the visit planner sets the date to "2026-12-24", the kind to "Inspection" and ticks done
And saves the visit
Then the visit's date is "2026-12-24", its kind is "Inspection" and it is done, in the Admin
```

### Requirement: Each kind of column gets the Admin's control for it

A Choice SHALL offer the column's choices by their labels. A Reference SHALL use the platform's picker. An attachment SHALL be uploaded with the person's own rights, and shown as a link to the file.

#### Scenario: A visit's photo is attached on the app's page

```gherkin
Given the app "visits" with the visit "VIS-1"
And a visit planner on the app's page for the visit "VIS-1"
When the visit planner attaches the photo "gate.png" and saves the visit
Then the visit's photo is "gate.png" in the Admin
```
