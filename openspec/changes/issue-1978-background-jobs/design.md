## Decisions

The owner agreed each of these on 1-Jan-2027 (#1978, "Agreed design").

### 1. An empty run is not recorded at all

A scheduled run that succeeded on its first try, reported no result and changed nothing writes no Job Execution and no Request Log row. The Scheduled Job's last-run fields are updated and a counter, `quiet_runs`, goes up by one; a recorded run sets it back to zero.

Rejected: recording every run and deleting empty ones after a day. That still writes and deletes about 13,000 rows a day on the site measured, and each costs write-ahead log twice. Rejected: one summary row per job per day. The counter on the job says nearly the same with no extra table.

"Changed something" is known without the job saying so only for an app's job, whose runner already tracks the Tables it saved to, the people it notified or disabled and the mail it sent. A platform job says it by reporting a result.

### 2. The queue row of a schedule is reused

A scheduled occurrence that will recur moves its own queue row to the next time (`queued`, attempts back to zero). Rejected: inserting a new row and deleting the finished one, which writes the same log as today. A run that fails for good is the exception: its row stays `failed`, so Retry and the error stay where they are, and a new row is queued for the next occurrence.

### 3. One clean-up, in portions, that also clears the backlog

The daily job that purges the Request Log also removes job records: 5,000 rows per statement, each its own transaction, for at most two minutes a run; if more remain it queues itself again five minutes later. The backlog of a site's first update is the same rule, not a migration: a migration runs in one transaction while the site is down, and 400,000 deletes there would lock the tables and write the log in one piece.

An old empty run is recognised by what it recorded: a Job Execution that succeeded on try 1 with no result, for a queue row the schedule made.

### 4. A daily job's time is a field on the job, in the site's time zone

`runs_at`, "HH:MM". The next run is the next time the site's clock shows it, worked out by Postgres so daylight saving is right. An update moves a waiting run only earlier, so no day is skipped; a person's own change of the time moves it either way. Rejected: one site-wide hour, which cannot order jobs that read each other's work. The people jobs get 6:00, 6:01, 6:02, 6:03 and 6:04: jobs run one at a time, in the order they fall due, so this is their order.

### 5. A lost run is found by a heartbeat on the queue row

While a job runs, its worker stamps the row every 30 seconds. A `running` row not stamped for five minutes has lost its server, whichever server that was. Rejected: resetting `running` rows at start-up, which during an update would run a job twice while the old server is still working on it (#978). A lost run counts as a failed try and goes back on the queue; jobs are at-least-once already.

A worker's ending is applied only while the entry is still on the try it claimed, so one that ends after its run was taken for lost changes nothing. A lost run found more than a day later is failed and shown, not run again by itself: a site's first update may hold entries left running months ago, and nobody wants last month's email sent today.

Deliberately not handled: a server that stalls for more than five minutes and then finishes its job, after another server has run it again (the work is done twice; the records are right). During the one update that brings this in, the old server stamps nothing, so a job it has been running for over five minutes is run again by the new one.

## What stays

One job at a time (owner: no second lane now). The cadences offered, "every minute" included. Job records still go with an app that is removed.
