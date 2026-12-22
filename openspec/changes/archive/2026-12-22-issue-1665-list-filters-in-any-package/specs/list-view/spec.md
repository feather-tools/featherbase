## ADDED Requirements

### Requirement: A package's list shows its filters and Status as the Admin's does

A package's list SHALL show every filter on it: in its box where a box shows it, otherwise as a chip the person can take off, with Clear All Filters and Add filter as in the Admin's list. A link column's box and Add filter's value SHALL pick a row the person may read. Where the Table's rows can be retired, it SHALL offer Status (Active, Retired, All), remembered for the person as in the Admin, and mark a retired row.

#### Scenario: A package's list shows a filter it has no box for as a chip

```gherkin
Given the items "Apricots", "Beans" and "Cumin" with the quantities 5, 2 and 1
When the user adds the filter "Quantity > 1" on the app's page with Add filter
Then the app's page lists "Apricots" and "Beans"
And the filter shows as the chip "Quantity > 1"
And its ✕ takes it off, and the app's page lists all three items again
```

#### Scenario: A package's list shows its retired items under Status Retired

```gherkin
Given the items "Apricots", "Beans" and "Cumin", of which "Cumin" is retired
When the user opens the app's page
Then the app's page lists "Apricots" and "Beans"
And under the Status "Retired" it lists only "Cumin", marked Retired
```
