# List View

## ADDED Requirements

### Requirement: Table Settings shows the rules other packages add

Table Settings SHALL list the rules other packages add to the Table, in the order they run after the Table's own (#1623). Each names its package, as a link to it, what it checks on each save and what it refuses. A rule whose package is switched off SHALL be marked paused: it does not run. Anyone who may read the Table sees the list; a Table no package adds a rule to has none.

#### Scenario: Two packages' rules on Shop Store

```gherkin
Given the packages "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"
When a System Manager opens its settings
Then the rules read, in order, "Alpha rules" checking "Every store needs a code", then "Zeta rules" checking "Marks the trail" and refusing "Keeps a store that has a code"
And neither is paused
```

#### Scenario: A switched-off package's rule is paused

```gherkin
Given the packages "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"
And "Alpha rules" is switched off
When a System Manager opens its settings
Then the rule from "Alpha rules" is paused and the rule from "Zeta rules" is not
```

#### Scenario: A reader sees the rules

```gherkin
Given the packages "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"
And the user may only read "Shop Store"
When the user opens its settings
Then the user sees both rules
```

#### Scenario: No package adds a rule to Shop Store

```gherkin
Given no package adds a rule to the table "Shop Store"
When a System Manager opens its settings
Then no rules from other packages are listed
```
