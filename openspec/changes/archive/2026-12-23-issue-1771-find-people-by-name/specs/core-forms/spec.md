# Row Editing

## REMOVED Requirements

### Requirement: One picker chooses a person, by what people know them by

**Reason**: Everyone signed in can find a person now, by name or email address (#1771), so nobody is told they can't look people up.
**Migration**: None. The next requirement replaces it.

## ADDED Requirements

### Requirement: One picker chooses a person, by name or email address

The platform SHALL have one person picker, used in the Admin and on any app's page. It SHALL find people by name or email address, and by @username or employee code for someone who may read those, show each by name and never by their id, and offer the people the server's people search gives this person (Finding People). A page MAY leave out people it has already chosen.

#### Scenario: A visit's lead is picked by name on the app's page

```gherkin
Given the people "Asha Rao" and "Ben Ortiz"
And a visit planner who may not read people's records
And the visit planner on the app's page for the visit "VIS-1"
When the visit planner types "Asha" into the lead picker
Then the visit planner is offered "Asha Rao" by name
When the visit planner picks "Asha Rao" and saves the visit
Then the visit's lead is "Asha Rao" in the Admin
```

#### Scenario: A list is filtered by a person found by name

```gherkin
Given the visit "VIS-1" led by "Asha Rao" and the visit "VIS-2" led by "Ben Ortiz"
And a visit planner who may not read people's records
When the visit planner filters the visits by the lead "Asha Rao", found by name
Then the list shows only "VIS-1"
```
