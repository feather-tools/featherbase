# Datasets

## ADDED Requirements

### Requirement: Datasets that belong together switch together
An app may name datasets that belong together. They SHALL switch to a new run at the same moment, or none of them SHALL switch. When one of them is refused or fails, each of them SHALL keep its last good data and say which one stopped it and why.

#### Scenario: A new run of datasets that belong together

```gherkin
Given "Plan by month" and "Price notes" belong together and hold the run "Dec-1"
And the warehouse has the run "Dec-2"
When "Plan by month" is checked for a new run
Then both hold the run "Dec-2" from the same moment
```

#### Scenario: One of them is refused

```gherkin
Given "Plan by month" and "Price notes" belong together and hold the run "Dec-1"
And the warehouse has the run "Dec-2", with the column "note" of "Price notes" renamed
When "Plan by month" is checked for a new run
Then both still hold the run "Dec-1"
And the page of "Plan by month" says "Price notes" stopped it, and why
```

### Requirement: Datasets that belong together load at one time
When a System Manager chooses when one of the datasets that belong together loads, all of them SHALL load at that time.

#### Scenario: The time is chosen for one of them

```gherkin
Given "Plan by month" and "Price notes" belong together
When a System Manager sets "Price notes" to load daily at 21:30
Then "Plan by month" loads daily at 21:30 too
```
