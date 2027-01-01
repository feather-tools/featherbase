# Tables and Fields

## ADDED Requirements

### Requirement: A column can show a value from the linked row

A builder MAY add a column that shows a value from the row a link column points at, such as the client's city on a project. It SHALL always show the linked row's value as it is now, SHALL be empty while the link is empty, and SHALL NOT be something anyone types into. A list and a form SHALL draw it as they draw the column it shows: a date as a date, a choice as a choice, a link as a link.

#### Scenario: The project shows its client's city

```gherkin
Given the project "Harbour Bridge" links to the client "Acme", whose city is "Kochi"
And projects have a column that shows their client's city
When the user opens the list of projects
Then "Harbour Bridge" shows the city "Kochi"
And once Acme's city is changed to "Chennai", "Harbour Bridge" shows "Chennai"
And a project with no client shows no city
And a save that sends a city for "Harbour Bridge" leaves it showing "Chennai"
```

### Requirement: A column can count the rows that link here

A builder MAY add a column that shows how many rows of another table link to the row, such as a project's tasks, and MAY have it count only the rows that match a filter, such as the tasks still open. A row nothing links to SHALL show zero.

#### Scenario: The project shows three tasks, two of them open

```gherkin
Given the project "Harbour Bridge" has three tasks, two of them open
And projects have a column that counts their tasks and one that counts their open tasks
When the user opens the project "Harbour Bridge"
Then it shows 3 tasks and 2 open tasks
And a project with no tasks shows 0 of each
```

### Requirement: A shown value is never more than the viewer may read

A column that shows a linked row's value SHALL be empty for a viewer who could not read that value on the linked row itself. A column that counts rows SHALL count only the rows the viewer may read, and SHALL be empty for a viewer who may read none of that table.

#### Scenario: The city stays empty for someone who may not read clients

```gherkin
Given the project "Harbour Bridge" links to the client "Acme", whose city is "Kochi"
And projects have a column that shows their client's city
And a coordinator who may read projects but not clients
When the coordinator opens the list of projects
Then "Harbour Bridge" shows no city
```

#### Scenario: The coordinator's count holds only their own tasks

```gherkin
Given the project "Harbour Bridge" has three tasks, one of them the coordinator's
And projects have a column that counts their tasks
And a coordinator who may read projects, and only their own tasks
When the coordinator opens the list of projects
Then "Harbour Bridge" shows 1 task
```

### Requirement: A list sorts and filters by a shown value or a count

A list SHALL sort and filter by a column that shows a linked row's value, or that counts rows, as it does by any other column.

#### Scenario: Projects in Kochi, busiest first

```gherkin
Given the projects "Harbour Bridge" and "Ring Road" link to clients in "Kochi", and "Metro Depot" to a client in "Chennai"
And "Ring Road" has more tasks than "Harbour Bridge"
When the user filters the projects to the city "Kochi", most tasks first
Then the list shows "Ring Road", then "Harbour Bridge"
```

### Requirement: A shown value or a count must name what exists

A column that shows a linked row's value SHALL name a link column of its own table and a column of the table that link points at. A column that counts rows SHALL name a table and a link column of it that points back. Saving a table with one that does not SHALL be refused, saying what is wrong, and so SHALL checking an app's files. When a column or table one of them names is renamed, it SHALL keep showing what it showed.

#### Scenario: A city column through a column that is not a link

```gherkin
Given projects have a text column "title"
When a builder adds a column that shows the city of the row "title" links to
Then the table is not saved
And the builder is told "title" is not a link column of projects
```
