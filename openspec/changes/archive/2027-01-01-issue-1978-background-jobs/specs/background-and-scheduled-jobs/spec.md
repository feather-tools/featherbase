# Background and Scheduled Jobs

## ADDED Requirements

### Requirement: A scheduled run with nothing to do leaves no record

A scheduled run that finds nothing to do SHALL leave no record of its own. Its job still shows when it last ran, that it worked, and how many such runs there have been since the last one that was recorded.

#### Scenario: The stock check finds nothing

```gherkin
Given a stock check that runs every 15 minutes and finds nothing to do
When the stock check runs three times
Then the stock check shows its last run as successful, with three runs that had nothing to do
And there is no record of any of those runs
```

#### Scenario: A thousand empty runs

```gherkin
Given a stock check that runs every 15 minutes and finds nothing to do
When the stock check runs a thousand times
Then the queue holds one entry for the stock check
And there is no record of any of those runs
```

### Requirement: A run with something to say is recorded

A run SHALL be recorded, in the history of runs and in the record of server calls, when it fails, refuses, is tried again, was started by a person or an event, reports a result or changed something.

#### Scenario: The stock check reports a result

```gherkin
Given a stock check that runs every 15 minutes and finds nothing to do
And the stock check has run three times
When the stock check runs and reports "2 items reordered"
Then that run is recorded with its result
And the stock check shows no runs that had nothing to do
```

#### Scenario: A System Manager runs the stock check now

```gherkin
Given a stock check that runs every 15 minutes and finds nothing to do
When a System Manager runs the stock check now
Then that run is recorded
```

#### Scenario: The stock check fails

```gherkin
Given a stock check that runs every 15 minutes and fails every time
When the stock check has used up its tries
Then each try is recorded with its error
```

### Requirement: Old job records are removed

A daily clean-up SHALL remove the record of a run that worked after 30 days, and the record of a failure or a refusal, and a failed job, after 400 days. A job that is waiting or running is never removed.

#### Scenario: A run that worked a month ago

```gherkin
Given the stock check reported a result 31 days ago
When the daily clean-up runs
Then the record of that run is gone
```

#### Scenario: A failure from a month ago

```gherkin
Given the stock check failed for good 31 days ago
When the daily clean-up runs
Then the failure is still recorded with its error
And a System Manager can still retry the failed job
```

#### Scenario: A failure from more than 400 days ago

```gherkin
Given the stock check failed for good 401 days ago
When the daily clean-up runs
Then the failure and its failed job are gone
```

#### Scenario: A job that has waited a month

```gherkin
Given a job was queued 31 days ago and has not run yet
When the daily clean-up runs
Then the job is still waiting
```

#### Scenario: Records of empty runs from before

```gherkin
Given a site that recorded three stock checks with nothing to do and one that reported a result, all last week
When the daily clean-up runs
Then the three empty runs are gone
And the run that reported a result is still recorded
```

### Requirement: A daily job runs at its time of day

A daily job SHALL run at a time of day in the site's time zone: 6:00 in the morning, unless a System Manager sets another time for that job.

#### Scenario: A daily stock count with no time set

```gherkin
Given a site in the Asia/Kolkata time zone
When a daily stock count has run
Then its next run is at 6:00 in the morning, Kolkata time
```

#### Scenario: A System Manager moves the stock count to the evening

```gherkin
Given a site in the Asia/Kolkata time zone
When a System Manager sets the daily stock count to run at 21:30
Then its next run is at 9:30 in the evening, Kolkata time
```

#### Scenario: A time that is not a time

```gherkin
Given a daily stock count
When a System Manager sets it to run at "25:00"
Then the change is refused and the message points at the time
```

### Requirement: A failed run waits before it is tried again

A run that fails SHALL be tried again a minute later, and a run that fails twice five minutes after that, so a short outage is over before the tries are used up.

#### Scenario: The stock check fails twice

```gherkin
Given a stock check that fails
When it fails on its first try
Then its second try is due a minute later
And when that fails too, its third try is due five minutes later
```

### Requirement: A job whose server has gone is run again

A job that was running when its server stopped SHALL go back on the queue once there has been no sign of life from that server for five minutes. That counts as one failed try; a job with no tries left is failed and shown to System Managers.

#### Scenario: The server is replaced while the stock check runs

```gherkin
Given the stock check is running and its server has shown no sign of life for six minutes
When another server looks for work
Then the stock check is waiting to run again, with one try used
And the lost try is recorded as a failure saying the server stopped
```

#### Scenario: A long job on a server that is still there

```gherkin
Given the stock check has been running for six minutes on a server that is still working
When another server looks for work
Then the stock check is still running
```

#### Scenario: The lost try was the last

```gherkin
Given the stock check is on its last try and its server has shown no sign of life for six minutes
When another server looks for work
Then the stock check's run is failed
And its next scheduled run is waiting
```

### Requirement: An app's new job waits for the updated server

During an update, a run of an app's scheduled job taken by a server that does not yet have that job SHALL be put back for the updated server, as a platform job's is, and not failed.

#### Scenario: An old server takes an app's new job

```gherkin
Given an app's update has added a scheduled restock job that this server does not have yet
When this server takes the restock job's first run
Then the run is put back on the queue with no try used
```

## MODIFIED Requirements

### Requirement: A scheduled job keeps its time
A scheduled job's next run SHALL be counted from when this run was due, however late it started or long it took; a daily job's next run is at its time of day. Times missed meanwhile SHALL be skipped, not caught up one by one.

#### Scenario: A daily job that ran late

```gherkin
Given a daily job was due 35 minutes ago
When it runs
Then its next run is at its time of day, within a day, however late this one was
```

#### Scenario: An hourly job that ran late

```gherkin
Given an hourly job was due 35 minutes ago
When it runs
Then its next run is due an hour after the time it was due, not an hour from now
```

#### Scenario: A job every minute that missed half an hour

```gherkin
Given a job that runs every minute was due 35 minutes ago
When it runs
Then one next run is waiting, due within a minute
```
