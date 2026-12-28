# Instance Health

## ADDED Requirements

### Requirement: A late job names the job it waits for
Jobs run one at a time. While a scheduled job is late only because another is running, its check SHALL pass and name that job. Once the other has run for more than two hours, the check SHALL fail, still naming it.

#### Scenario: A long job holds up a short one

```gherkin
Given a job that runs every minute last ran 35 minutes ago and its next run is waiting
And another job, "Sync the org chart", has been running for 34 minutes
When a System Manager looks at Instance Health
Then the late job's check passes and says it is waiting for "Sync the org chart"
```

#### Scenario: The long job has just ended

```gherkin
Given a job that runs every minute last ran 35 minutes ago and its next run is waiting
And another job, "Sync the org chart", ran for 34 minutes and ended a minute ago
When a System Manager looks at Instance Health
Then the late job's check passes and says it waited for "Sync the org chart"
```

#### Scenario: The long job never ends

```gherkin
Given a job that runs every minute last ran three hours ago and its next run is waiting
And another job, "Sync the org chart", has been running for almost three hours
When a System Manager looks at Instance Health
Then the late job's check fails, saying that "Sync the org chart" may be stuck
```
