## Why

On an instance with about 9,200 people, the daily job that works out who holds an app role from the org chart takes over half an hour (#1814). Jobs run one at a time, so every other job waits, Instance Health reports faults that are not there, and the job itself starts later every day.

## What Changes

- The job asks for many people's places together, so what everyone needs is read once and each person's own rows are read in groups. Who holds a role, and the reason shown, stay as they were; a run that cannot answer for anyone still changes nobody.
- A scheduled job's next run is counted from when this run was due, not from when it ended, so a daily job keeps its time of day.
- Instance Health says which job a late one is waiting for, instead of saying that the background worker may have stopped. A job still running after two hours is reported as perhaps stuck.

Left out: running a long job beside the others. Jobs are written knowing that no other job runs at the same time, so each would need checking first. With this job down to seconds, nothing is waiting on it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-roles-from-org-chart`: the run reads the org chart for many people together.
- `background-and-scheduled-jobs`: a schedule keeps its time.
- `instance-health`: a late job names the job it waits for.

## Impact

- **Apps:** none has to change. A scope provider is now asked for up to 250 people at the same time in one run. Requests from many people at once already overlapped, but each had its own transaction and its own reads; here they share both. A provider that keeps something between calls (a promise, a lock, a limit) still gets an answer for everyone, only with fewer reads shared.
- **Data:** none changes.
