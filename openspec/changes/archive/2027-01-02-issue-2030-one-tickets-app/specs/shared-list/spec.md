# Shared list

## ADDED Requirements

### Requirement: Show only part of a list

A list SHALL have a Filter button for whatever it can be grouped by, with nothing declared. Choosing one value, such as one status, SHALL leave only the rows that have it, in every layout, and each value offered SHALL say how many rows it would leave. What the list is filtered by SHALL stand above it, each to be taken away by itself.

#### Scenario: Asha sees only the Jobs that are done

```gherkin
Given two Jobs in the stage "Open" and one in "Done"
When Asha filters the list by the stage "Done", which says it has 1
Then only that Job is listed, and "Stage: Done" stands above the list
And when she takes that away, all three are listed
```

### Requirement: A filter reaches and lasts as a search does

Like a search, a filter SHALL reach the rows a list otherwise leaves out. It SHALL end when the user adds a row, so that the new one is seen, and SHALL last only while the list is on the page.

#### Scenario: Asha adds an Item while the list is filtered

```gherkin
Given Asha has filtered the list of Items by the shelf "Top"
When she adds the Item "Tamarind" at the top of the list
Then the filter is gone, and "Tamarind" is listed
```
