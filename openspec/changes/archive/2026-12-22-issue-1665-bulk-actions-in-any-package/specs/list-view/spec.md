## MODIFIED Requirements

### Requirement: Act on many rows at once

The user SHALL be able to change or delete several selected rows from one place, in the Admin's list and in a Table's
list on a package's page alike. The server SHALL check every selected row against the user's own permission, whichever
page asks. On a Table the platform stores, one refused row SHALL leave every selected row as it was, and the refusal
SHALL name that row as a link and say why.

#### Scenario: Change one field for many rows

- **WHEN** the user selects five rows and sets their "Status" to "Closed"
- **THEN** all five rows show "Closed"

#### Scenario: Delete several rows

- **WHEN** the user selects two rows and deletes them
- **THEN** both rows leave the list and the total count drops by two

#### Scenario: Several rows changed on a package's page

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

#### Scenario: Several rows deleted on a package's page

```gherkin
Given the items "Apricots", "Beans" and "Cumin", which the user may delete
When the user picks "Apricots" and "Beans" on the app's page, chooses Delete rows and confirms
Then the app's page lists only "Cumin", with a total of 1
```
