## ADDED Requirements

### Requirement: A package's page picks linked rows as the Admin does

A package's page SHALL be able to place the platform's own picker for a field that links to another Table's rows. Naming the Table is enough, and the page SHALL declare nothing else. The picker SHALL search and show rows as the Admin's does, by their title, and SHALL offer only the rows the server's search gives this person.

#### Scenario: A planner picks a Job's site by a few letters on the app's page

```gherkin
Given the app "planner" with the sites "North Yard" and "South Dock"
And a planner on the app's page
When the planner types "Yard" into the site picker
Then the planner is offered only "North Yard"
When the planner picks "North Yard" and saves the Job
Then the Job's site is "North Yard" in the Admin
```

### Requirement: One picker chooses a person, by what people know them by

The platform SHALL have one person picker, used in the Admin and on any package's page. It SHALL find people by name, @username, address or employee code, show each by name and never by their id, and offer only the people the server's people search gives this person. A page MAY leave out people it has already chosen.

#### Scenario: A planner picks a Job's lead by name on the app's page

```gherkin
Given the people "Asha Rao" and "Ben Ortiz"
And a planner on the app's page
When the planner types "Asha" into the lead picker
Then the planner is offered "Asha Rao" by name
When the planner picks "Asha Rao" and saves the Job
Then the Job's lead is "Asha Rao" in the Admin
```
