## ADDED Requirements

### Requirement: Sort from the top of the list

A list SHALL have a Sort button beside its grouping in every layout, for each column that sorts, and for when a record was created and last changed where its rows say so, shown as a column or not. The menu SHALL say which way round in words, and SHALL offer the list's own order again. Groups SHALL stay, each sorted inside. It SHALL be the same choice as a click on a heading, and kept for the person as that is. A list with no column that sorts keeps its own order.

#### Scenario: Asha finds the Job she added last

```gherkin
Given Jobs added in the order "One", "Two" and "Three", in a list that shows no date
When Asha sorts the list by "Created"
Then "Three" is first, and the list is sorted the same the next time
```

## MODIFIED Requirements

### Requirement: Cards can be picked and sorted like the table

Cards SHALL offer what the table's headings do: on a page that acts on several rows a box on each card, with the same
range and the same bar. The sort SHALL be the same choice in both.

#### Scenario: Pick and sort the Jobs as cards

```gherkin
Given four Jobs as cards, one of them open, on a page that acts on picked Jobs
When the user picks the first card, and the third while holding Shift
Then three Jobs are picked, and "One" is still open
When the user lets go of them and sorts the cards by "Title"
Then the cards are in the order of their titles, also the next time
```
