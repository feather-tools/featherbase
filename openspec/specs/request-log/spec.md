# Request Log

## Purpose
The Request Log is the record of every call the server answered and every job it ran, for the administrators of an instance. It says what happened, and what it cost.

## Requirements

### Requirement: Each record says what the call cost the database
The record of a call or of a job's run SHALL say how many queries it made and how long it waited for the database, so a heavy call is found by looking. What the Request Log itself writes SHALL NOT be counted.

#### Scenario: Two notes asked for one by one cost twice as much as one

```gherkin
Given an app whose page can ask for one note or for two notes one after the other
When a page asks for one note, and another page asks for two
Then the Request Log says the first call made 1 query and the second made 2
And each says how long it waited for the database, no longer than the call took
```

#### Scenario: A job's run says what it cost

```gherkin
Given a job that asks the database 3 times
When the job runs
Then the Request Log's record of the run says it made 3 queries
```

#### Scenario: An administrator finds the heaviest call

```gherkin
Given a call that made 2 queries and a call that made 1
When a System Manager sorts the Request Log by the number of queries, highest first
Then the call that made 2 is listed above the call that made 1
```
