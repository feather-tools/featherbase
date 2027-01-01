# List View

## MODIFIED Requirements

### Requirement: Act on many rows at once

The user SHALL be able to change or delete several selected rows from one place, in the Admin's list and in a Table's
list on an app's page alike. The server SHALL check every selected row against the user's own permission, whichever
page asks. On a Table the platform stores, one refused row SHALL leave every selected row as it was, and the refusal
SHALL name that row as a link and say why.

#### Scenario: Change one field for many rows

- **WHEN** the user selects five rows and sets their "Status" to "Closed"
- **THEN** all five rows show "Closed"

#### Scenario: Delete several rows

- **WHEN** the user selects two rows and deletes them
- **THEN** both rows leave the list and the total count drops by two

#### Scenario: Several rows changed on an app's page

```gherkin
Given the items "Apricots" and "Beans" on the shelf "Top" and "Cumin" on the shelf "Bottom"
When the user picks "Apricots" and "Beans" on the app's page and sets their Shelf to "Bottom"
Then the app's page shows all three items on the shelf "Bottom"
And the Admin's list shows the same
```

#### Scenario: One picked row the user may not change

```gherkin
Given the user added the item "Apricots", may change only the items they added, and "Beans" was added by someone else
When the user picks both on the app's page and sets their Shelf to "Bottom"
Then the app's page says that no rows were changed and names "Beans" as a link
And both items stay on the shelf "Top"
```

#### Scenario: Several rows deleted on an app's page

```gherkin
Given the items "Apricots", "Beans" and "Cumin", which the user may delete
When the user picks "Apricots" and "Beans" on the app's page, chooses Delete rows and confirms
Then the app's page lists only "Cumin", with a total of 1
```

### Requirement: Deleting many rows asks first

Before deleting several selected rows that nothing could bring back at once, the list SHALL ask the user to confirm, naming how many. Backing out deletes nothing. Where a Delete keeps the rows and the page can offer Undo, they are deleted at once and Undo is offered instead.

#### Scenario: The user backs out

- **WHEN** the user selects three rows on a page that offers no Undo, chooses to delete them and then cancels
- **THEN** all three rows stay and are still selected

### Requirement: An app's list shows its filters and Status as the Admin's does

An app's list SHALL show every filter on it: in its box where a box shows it, otherwise as a chip the person can take off, with Clear All Filters and Add filter as in the Admin's list. A link column's box and Add filter's value SHALL pick a row the person may read. Where the Table keeps its deleted rows, it SHALL offer Status (Active, Deleted, All), remembered for the person as in the Admin, and mark a deleted row.

#### Scenario: An app's list shows a filter it has no box for as a chip

```gherkin
Given the items "Apricots", "Beans" and "Cumin" with the quantities 5, 2 and 1
When the user adds the filter "Quantity > 1" on the app's page with Add filter
Then the app's page lists "Apricots" and "Beans"
And the filter shows as the chip "Quantity > 1"
And its ✕ takes it off, and the app's page lists all three items again
```

#### Scenario: An app's list shows its retired items under Status Retired

```gherkin
Given the items "Apricots", "Beans" and "Cumin", of which "Cumin" is deleted
When the user opens the app's page
Then the app's page lists "Apricots" and "Beans"
And under the Status "Deleted" it lists only "Cumin", marked Deleted
```
