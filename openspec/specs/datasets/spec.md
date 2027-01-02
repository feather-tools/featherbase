# datasets Specification

## Purpose
See the data every app reads from a warehouse or another database in one place, choose when each dataset loads, and trust that a load which fails leaves the last good data.

## Requirements

### Requirement: See every dataset in one place
A dataset is the rows an app reads from a warehouse or another database, kept in Featherbase. A System Manager SHALL see every dataset the installed apps declare in one list, with its app, when it loads, its last good load, the rows it holds and how its last try ended.

#### Scenario: The user looks over the datasets

```gherkin
Given the app "Store Planning" declares the datasets "Plan by month" and "Price notes", each kept in a different way
And "Plan by month" last loaded 18420 rows
When a System Manager opens the datasets
Then both are listed under "Store Planning"
And "Plan by month" shows 18420 rows and the time of that load
```

#### Scenario: Someone who is not a System Manager looks

```gherkin
Given the user may read "Plan by month" but is not a System Manager
When the user asks for the datasets
Then the user is refused
```

### Requirement: Choose when a dataset loads
A System Manager SHALL be able to choose whether a dataset loads by hand, every hour, every 4 hours, or daily at a time of day. An app may suggest how its dataset starts; an update of the app SHALL NOT change what a System Manager chose.

#### Scenario: Plan by month loads every hour

```gherkin
Given "Plan by month" loads by hand
And the warehouse has a new run
When a System Manager sets it to load every hour and an hour passes
Then "Plan by month" holds the new run without anyone asking
```

#### Scenario: An hour with no new run

```gherkin
Given "Plan by month" loads every hour
And the warehouse still names the run it holds
When an hour passes
Then nothing is loaded and no record is left of the look
```

#### Scenario: The app is updated

```gherkin
Given a System Manager set "Plan by month" to load daily at 21:30
When "Store Planning" is updated to a version that suggests every 4 hours
Then "Plan by month" still loads daily at 21:30
```

### Requirement: A dataset starts as its kind always did
Until someone chooses otherwise, and unless its app suggests otherwise, a read-only copy SHALL load by hand and a dataset kept as a snapshot SHALL load every 4 hours once somebody has opened it. The first time somebody opens a snapshot that was never loaded, it SHALL load without being asked.

#### Scenario: Somebody opens the price notes for the first time

```gherkin
Given "Price notes" is kept as a snapshot and was never loaded
When the user opens the page that reads it
Then "Price notes" is loaded without a System Manager asking
```

### Requirement: Load a dataset on request
A System Manager, or a person the app lets load it, SHALL be able to load any dataset now, or to check for a new run first, whichever way it is kept.

#### Scenario: The price notes are loaded now

```gherkin
Given "Price notes" holds yesterday's notes
When a System Manager loads it now
Then "Price notes" holds today's notes
```

### Requirement: A failed load keeps the last good data and is told
When a load fails or is refused, whichever way the dataset is kept and whoever started it, people SHALL keep the last good data, the dataset SHALL say why, and the System Managers SHALL be emailed.

#### Scenario: A column is renamed in the warehouse

```gherkin
Given "Price notes" holds yesterday's notes and loads every 4 hours
And the warehouse renamed its column "note" to "remark"
When it is next due
Then "Price notes" still holds yesterday's notes
And its page says the column "note" is missing
And the System Managers are emailed
```

### Requirement: A dataset no app declares is removed
When no installed app declares a dataset any more, its rows SHALL be removed, whichever way it was kept.

#### Scenario: An update drops the price notes

```gherkin
Given "Price notes" holds today's notes
When "Store Planning" is updated to a version without "Price notes"
Then it leaves the list and its rows are removed
```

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
