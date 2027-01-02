## 1. Scenario tests first

- [x] 1.1 `apps/server/test/scenarios/job-records.test.ts`: one bound test per scenario of the delta spec

## 2. Records

- [x] 2.1 migration 0246: `quiet_runs` and `runs_at` on Scheduled Job, `heartbeat_at` and `due_at` on Background Job, the indexes, the changed cadences and times
- [x] 2.2 An empty scheduled run writes no Job Execution and no Request Log row; the counter
- [x] 2.3 A schedule's queue row is reused
- [x] 2.4 The clean-up: time limits, old empty runs, portions; part of the daily purge
- [x] 2.5 A dataset copy no installed app declares is removed

## 3. Schedules

- [x] 3.1 A daily job's time of day, in the site's time zone; its validation
- [x] 3.2 SLA every 15 minutes, roster link daily, the leaver list after a change; the SLA job and the emailed reports say what they did

## 4. Reliability

- [x] 4.1 A failed run waits 1 minute, then 5
- [x] 4.2 An app's new job is handed back during an update
- [x] 4.3 A job whose server has gone is run again (#978)

## 5. Proof

- [x] 5.1 Both typechecks, the server suite, `pnpm check:scenarios`, `pnpm check:specs`
- [x] 5.2 Measured on a made-up site with a live site's number of runs: rows and log per run before and after, the clean-up's time, written in the PR
- [x] 5.3 Reviews (Fable, Opus, adversarial), findings fixed
