## ADDED Requirements

### Requirement: Every choice opens the same list

Wherever a user picks one choice from a list, the platform SHALL open the same list, by mouse or keyboard, with the current choice marked. A list of more than seven choices SHALL offer a search that narrows it by the words shown. Leaving the list without picking SHALL change nothing. On a touch screen the device's own list SHALL open instead.

#### Scenario: Find a choice in a long list

```gherkin
Given a field with ten cities to choose from, holding "Kochi"
When the user opens it, types "mun" and presses Enter
Then the field holds "Munnar"
```

#### Scenario: A short list needs no search

```gherkin
Given a field with the choices "Open" and "Done", holding "Open"
When the user opens it
Then "Open" is marked as the current choice, and there is no search
```

#### Scenario: Leave the list without picking

```gherkin
Given a field holding "Kochi" whose list is open
When the user presses Escape
Then the list closes and the field still holds "Kochi"
```
