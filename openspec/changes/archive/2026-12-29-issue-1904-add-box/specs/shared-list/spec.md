## ADDED Requirements

### Requirement: The box that adds says so

The box at the top of a list that adds to it SHALL look like adding, not searching, and while the user types it SHALL say what Enter does, and offer to search the list for the words instead. Where the page or the Table has further fields it SHALL offer a few of them; one the row cannot do without SHALL be asked for. A list that only names its Table SHALL have the box for whoever may add a row, where the Table numbers its rows itself, unless the page leaves it out.

#### Scenario: Asha adds an item and sees where it landed

```gherkin
Given a list of Items that a page only names the Table of
When Asha types "Tamarind" in the box at its top
Then a line under it says that Enter adds the Item "Tamarind", and the next that it can search instead
When she presses Enter
Then "Tamarind" is in the list, marked as just added, and open beside it
```

#### Scenario: Asha adds an item with its shelf

```gherkin
Given Asha has typed "Tamarind" in the box at the top of a list of Items
When she opens more details, chooses the shelf "Top" and adds it
Then the Item "Tamarind" is on the shelf "Top"
```

### Requirement: What was just added is easy to find

A row the user just added from the top of a list SHALL be scrolled to and stand out, in every layout, until they go on to another. Where the list opens its records beside it, it SHALL open there, unless something in the open record is written and not saved. The keyboard SHALL stay in the box, ready for the next one. A row somebody else adds SHALL NOT be marked.

#### Scenario: Three tasks one after another

- **GIVEN** Meena adds "Order the racks" at the top of a list of tasks
- **WHEN** she goes on to type and add "Agree the lease"
- **THEN** "Agree the lease" stands out and is open, and "Order the racks" no longer stands out
