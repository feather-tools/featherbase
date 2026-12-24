## ADDED Requirements

### Requirement: A saved report on any app's page

An app's page SHALL be able to show a saved report by its name, a summary or a script report, with its filters and its export, using the platform's own component and nothing declared. It SHALL show the same rows, groups and totals as the Admin does to the same reader. An app's page SHALL NOT offer to change, save or pin the report. Who may open a report, and who may run a script report, SHALL be the same as in the Admin.

#### Scenario: A saved summary on an app's page

```gherkin
Given the saved summary "Stock by shelf" groups pantry items by shelf and totals their quantity
When the user opens the app's page that shows "Stock by shelf"
Then the page shows the same groups, counts and totals as the Admin
And the page offers no way to change, save or pin the report
```

#### Scenario: Filter and export on an app's page

```gherkin
Given the app's page shows "Stock by shelf"
When the user filters it to the shelf "Top" and exports it as CSV
Then the totals cover only the items on the shelf "Top"
And the file has only those items, with the same totals
```

#### Scenario: A script report on an app's page

```gherkin
Given the app's page shows the script report "Low stock" with the filter "Below"
When the user sets "Below" to 5, runs it and exports it as CSV
Then the page and the file show the same rows
```

#### Scenario: Someone who may not open the report

```gherkin
Given the app's page shows the script report "Low stock"
And the user has no access to reports
When the user opens the page
Then the page says the user can't open the report
And the script does not run
```

### Requirement: A summary holds only what its reader may read

Every count, total, group, bar and exported row of a summary SHALL come only from rows and columns its reader may read. A saved summary SHALL leave out a column its reader may not read and say that it did. A saved summary that groups or filters by a column its reader may not read SHALL NOT be shown to that reader, and SHALL say why.

#### Scenario: Two readers, two totals

```gherkin
Given Asha and Ravi each read only their own errands
And Asha has errands of 10 and 20 minutes and Ravi has one of 40
When each opens the saved summary "Errands by state" and exports it
Then Asha's page and file total 30 minutes over 2 errands
And Ravi's page and file total 40 minutes over 1 errand
```

#### Scenario: A total of a column the reader may not read

```gherkin
Given the saved summary "Errand costs" shows each errand's title and cost
And Asha may read errands but not their cost
When Asha opens "Errand costs" and exports it
Then neither the page nor the file has the cost or its total
And the page says a column is left out
```

#### Scenario: Grouped or filtered by a column the reader may not read

```gherkin
Given one saved summary groups errands by cost and another shows only errands costing over 100
And Asha may read errands but not their cost
When Asha opens each of them
Then each says it can't be shown because it uses a column Asha may not read
And neither shows a row, a group or a total
```

### Requirement: A record in a summary is named and links to it

Where a summary's column, group or bar holds a link to a record, it SHALL show the record's name as a link to the record, or plain words where the reader may not open it, and an exported file SHALL hold the same names.

#### Scenario: Items by supplier

```gherkin
Given pantry items from the suppliers "Lakeside Farm" and "Hill Dairy"
When the user opens a saved summary of items by supplier and exports it
Then the groups are named "Lakeside Farm" and "Hill Dairy" and each name leads to its supplier
And the file names the same groups
```

### Requirement: Export a script report as answered

A script report SHALL be exportable, as a CSV or XLSX file, with the columns and rows of the answer on screen, without running it again. Text in a CSV that a spreadsheet would run as a formula SHALL be written so it stays text.

#### Scenario: Filters changed but not run

```gherkin
Given the user has run the script report "Low stock"
When the user changes its filter and exports it without running it again
Then the file has the rows on screen
And the script has not run again
```
