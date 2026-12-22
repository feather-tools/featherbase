## ADDED Requirements

### Requirement: A package's page picks linked rows as the Admin does

A package's page SHALL be able to place the platform's own picker for a field that links to another Table's rows. Naming the Table is enough, and the page SHALL declare nothing else. The picker SHALL search and show rows as the Admin's does, by their title, and SHALL offer only the rows the server's search gives this person. A chosen row SHALL be a way to it, beside its box, where this person may open its Table, unless the page gives its own ways.

#### Scenario: A visit's site is picked by a few letters on the app's page

```gherkin
Given the app "visits" with the sites "North Yard" and "South Dock"
And a visit planner on the app's page for the visit "VIS-1"
When the visit planner types "Yard" into the site picker
Then the visit planner is offered only "North Yard"
When the visit planner picks "North Yard" and saves the visit
Then the visit's site is "North Yard" in the Admin
```

#### Scenario: A visit's chosen site opens from beside its box

```gherkin
Given the app "visits" with the site "North Yard"
And the visit "VIS-1" at "North Yard"
When a visit planner opens the app's page for the visit "VIS-1"
Then beside the site picker is a way to open "North Yard"
```

### Requirement: One picker chooses a person, by what people know them by

The platform SHALL have one person picker, used in the Admin and on any package's page. It SHALL find people by name, @username, address or employee code, show each by name and never by their id, and offer only the people the server's people search gives this person. A page MAY leave out people it has already chosen.

#### Scenario: A visit's lead is picked by name on the app's page

```gherkin
Given the people "Asha Rao" and "Ben Ortiz"
And a visit planner who may read people's names
And the visit planner on the app's page for the visit "VIS-1"
When the visit planner types "Asha" into the lead picker
Then the visit planner is offered "Asha Rao" by name
When the visit planner picks "Asha Rao" and saves the visit
Then the visit's lead is "Asha Rao" in the Admin
```

#### Scenario: Someone who may not look people up is told so

```gherkin
Given the people "Asha Rao" and "Ben Ortiz"
And a visit planner who may not read people
And the visit planner on the app's page for the visit "VIS-1"
When the visit planner types "Asha" into the lead picker
Then the visit planner is told they can't look people up here
And no one is offered
```
