## Why

Two months of one live site showed that background jobs record far more than anyone reads and run more often than their work needs (#1978). Every run left three records whether it did anything or not, and nothing removed them: 241,000 in each of two tables, almost all saying "ran, nothing to do". A job called daily ran 24 times a day, daily jobs ran at whatever time they were first switched on, a failed run used up its three tries within two seconds, and a run could be left "running" for good when the server was replaced (#978).

## What Changes

- A scheduled run that had nothing to do leaves no record. Its job still shows when it last ran and how many such runs there have been. A run that fails, refuses, is tried again, was started by a person or an event, reports a result or changed something is always recorded.
- A schedule waits in one place in the queue, however often it has run.
- Records of runs that worked are removed after 30 days; failures, refusals and failed jobs after 400 days; a job that is waiting or running, never. A daily clean-up removes them in small portions, and on a site's first update it clears what is already there by the same rules.
- A daily job runs at a time of day in the site's time zone: 6:00 in the morning unless a System Manager sets another.
- A failed run waits a minute before its second try and five minutes before its third.
- A job whose server has gone is run again. An app's new job that an old server takes during an update waits for the new one.
- Fewer runs: SLA breaches are looked for every 15 minutes, the staff roster is linked once a day, and the list of leavers who can still sign in is rebuilt once in the morning and after a run that changed someone.
- A dataset copy that no installed app declares any more is removed.

## Capabilities

### New Capabilities

### Modified Capabilities

- `background-and-scheduled-jobs`: what a run records, how long records are kept, a daily job's time, waiting between tries, a job whose server has gone, an app's new job during an update.

## Impact

- `apps/server`: migration 0242 (two columns on Scheduled Job, two on Background Job, four indexes, the changed cadences and times), `jobs.ts`, `job-records.ts` (new: the clean-up), `app-jobs.ts`, `app-datasets.ts`, `controllers/scheduled-job.ts`, `instance-health.ts`, the roster, leaver, SLA, emailed-report, dataset and purge jobs.
- `apps/web`: the Jobs page shows a daily job's time.
- An existing site, on its first update: its daily jobs move to the morning, its SLA and roster jobs to their new cadences unless changed there, and the next morning's clean-up removes its old empty-run records.
- No new screen. The time of day and the count of empty runs are fields on the Scheduled Job's own form.
- An app's job reads `job.run` as the name of one run. For a scheduled run it is now the queue entry's id with the time the run was due, since the entry is the same from run to run.
