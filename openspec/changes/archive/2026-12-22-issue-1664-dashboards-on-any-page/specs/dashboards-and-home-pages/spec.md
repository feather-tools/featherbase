## ADDED Requirements

### Requirement: Numbers and charts on any package's page

A package's page SHALL be able to show a whole dashboard by its name, one number, or one chart, with the platform's own component and nothing declared. It SHALL be the same as in the Admin, and every kind of number and chart SHALL be computed only from rows and columns the reader may read.

#### Scenario: A dashboard on a package's page

```gherkin
Given the dashboard "Shop floor" with the number "All tasks" and the chart "Tasks by quantity"
When the user opens the package's page that shows "Shop floor"
Then the page shows the same number and the same bars as the Admin
```

#### Scenario: Two readers, two answers

```gherkin
Given Asha and Ravi each read only their own errands
And Asha has 2 errands and Ravi has 1
When each opens a page that shows a number, a chart of the Table, a chart counting a report's rows and a chart of a report's values
Then every one of them shows Asha her 2 errands
And every one of them shows Ravi his 1 errand
```

### Requirement: A number or chart that can't be shown says why

A number or chart SHALL say in plain words that there is nothing to show, that the reader may not see it, or that it could not be read, and the last SHALL offer to try again. The rest of the page SHALL still show.

#### Scenario: A number the reader may not see

```gherkin
Given a page shows the number "All errands" and the number "All tasks"
And the user may read tasks but not errands
When the user opens the page
Then "All errands" says the user can't see it
And "All tasks" shows its number
```

### Requirement: A bar that stands for a record links to it

Where a chart's bars stand for records, each bar SHALL show the record's name as a link to the record, or as plain text where the reader may not open it.

#### Scenario: Errands by shop

```gherkin
Given errands at the shops "Lakeside" and "Hilltop"
When the user opens a chart of errands by shop
Then the bars are named "Lakeside" and "Hilltop"
And each name leads to its shop
```
