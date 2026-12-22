## ADDED Requirements

### Requirement: A package's page places a Table's list

A package's page SHALL be able to place the list of one of its Tables, naming only the Table. It SHALL show the person the same columns, sort, Search, field boxes and pages as the Admin's list. Its filters, sort and page SHALL live in the page's own address under the list's own names, leaving the page's path and other parameters as they were, and the person's sort and filters SHALL be remembered as in the Admin.

#### Scenario: A package's page lists what the Admin lists

```gherkin
Given the items "Apricots", "Beans" and "Cumin" on the shelves "Top", "Top" and "Bottom"
When the user narrows the list on the app's page to the shelf "Top" and sorts it by quantity
Then the app's page lists "Beans" before "Apricots"
And the page's own address is kept, with the list's filters and sort beside it
And the Admin's list, with the same filter, lists "Beans" before "Apricots"
```
