# Background And Scheduled Jobs

## ADDED Requirements

### Requirement: A scheduled job keeps its time
A scheduled job's next run SHALL be counted from when this run was due, however late it started or long it took. Times missed meanwhile SHALL be skipped, not caught up one by one.

#### Scenario: A daily job that ran late

```gherkin
Given a daily job was due 35 minutes ago
When it runs
Then its next run is due a day after the time it was due, not a day from now
```

#### Scenario: A job every minute that missed half an hour

```gherkin
Given a job that runs every minute was due 35 minutes ago
When it runs
Then one next run is waiting, due within a minute
```
