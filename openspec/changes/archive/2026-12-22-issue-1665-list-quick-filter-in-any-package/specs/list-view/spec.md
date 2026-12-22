## ADDED Requirements

### Requirement: A package's list is explored as the Admin's is

A package's list SHALL offer Quick Filter, Linked to… and Not linked to…, Choose Columns, Compact Rows, and the count and total of the rows its filters keep, each working as in the Admin's list. The columns, the density and whether Quick Filter is open SHALL be the person's own for that Table, the same on the package's page and in the Admin.

#### Scenario: A value picked in Quick Filter on a package's page narrows its list

```gherkin
Given the items "Apricots" and "Beans" supplied by "Hillside Farm", and "Cumin" by "Riverbank Mill"
When the user opens Quick Filter on the app's page and picks "Hillside Farm"
Then the app's page lists "Apricots" and "Beans"
And the pick shows as the chip "Supplier: Hillside Farm"
And the shelf "Bottom" counts 0
```

#### Scenario: Not linked to… on a package's page keeps the rows with no link to the one picked

```gherkin
Given the items "Apricots" supplied by "Hillside Farm" and "Cumin" by "Riverbank Mill"
When the user adds "Not linked to" the supplier "Hillside Farm" on the app's page with Add filter
Then the app's page lists only "Cumin"
And the filter shows as the chip "Not linked to Supplier: Hillside Farm"
```

#### Scenario: Columns chosen on a package's page show in the Admin's list too

```gherkin
Given the item "Apricots" on the shelf "Top"
When the user takes the column "Shelf" off the app's list with Choose Columns
Then the Admin's list of Items has no column "Shelf"
```

#### Scenario: A package's list totals the rows its filters keep

```gherkin
Given the items "Apricots", "Beans" and "Cumin" on the shelves "Top", "Top" and "Bottom" with the quantities 5, 2 and 1
When the user narrows the app's list to the shelf "Top"
Then the list says "Σ Quantity: 7"
```

### Requirement: A list read refuses a filter value its column can't take

A list read SHALL answer 400, naming the column, when a filter's value is not text, a number, true, false or empty (or, for "in" and "not in", a list of those), or when it is none of the values its column can hold.

#### Scenario: A hand-made filter value

- **WHEN** a list is read with a filter whose value is an object, or the text "abc" on a whole-number column
- **THEN** the answer is 400 and its message names the filter's column
