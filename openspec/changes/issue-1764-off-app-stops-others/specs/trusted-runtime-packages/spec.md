# Trusted Runtime Apps

## ADDED Requirements

### Requirement: An app that is off stops only itself

While an app is switched off, or can't run on this server, other apps' records that link to its
records SHALL still open and save with those links as they are, and their nested rows SHALL still
be listed. Its own records SHALL stay closed, and nothing they may point at SHALL be deleted. A
link to records the app keeps private is outside this promise.

#### Scenario: Another app's order still opens and saves

```gherkin
Given an order of the app "Shop" that links to a place of the app "Depot"
And the app "Depot" is switched off
When the user opens the order and changes its title
Then the order has the new title
And it still links to the same place
```

#### Scenario: A new link to a place waits for the app

```gherkin
Given an order of the app "Shop" that links to no place
And the app "Depot" is switched off
When the user links the order to a place of "Depot"
Then the save is refused
```

#### Scenario: Nested rows of the other app are still listed

```gherkin
Given the orders of "Shop" and the trips of "Depot" both hold packing lines
And the app "Depot" is switched off
When the user lists the packing lines
Then the lines of the orders are listed
And the lines of the trips are not
```

#### Scenario: An order a trip points at is kept

```gherkin
Given a trip of the app "Depot" that links to an order of the app "Shop"
And the app "Depot" is switched off
When the user deletes the order, for good or not
Then the delete is refused
And the order is still there
```
