# One way to give access: apps, levels and jobs (#1772)

## Why

Most Admin pages ask only "is this person a System Manager?". So every small need ends with System Manager being
given: three people were made System Manager only to use the Link MotherDuck Accounts page. The first draft of this
change gave a person an app at a level (records and actions), but it had no word for a page, and it left the Admin
out. The owner agreed one design on 24-Dec-2026 that joins the two. This change is a trial of it, built for real so
it can be tried on screen. It follows #1770.

## What changes

- **App**: may the person open it. An app that declares nothing keeps one level: everything.
- **Level**: a ready-made set of jobs.
- **Job**: one named piece of work. It holds its pages, its records (for each Table: view, add, edit and delete,
  each no, their own or all) and its actions together. A level is a set of jobs, not a grid of Tables. The grid is
  what you see when you open a job.
- Every Table of an app gets two jobs by itself, View and Change, with nothing written by the app's author.
- Access is given to one person, or to everyone who holds a role.
- One more job can be allowed beyond a level, with a reason and an optional end date.
- The Admin is an app in the same list. It has jobs and no levels. Two jobs are built: **Link MotherDuck Accounts**
  and **Watch Health And Jobs**. Someone holding only one of them opens the Admin, sees only what they may use, and
  every other Admin page stays closed to them.
- Rights only add up. Nothing takes one away.
- Some things are never a job, and a job that names one is refused: making System Managers, roles and
  permissions, installing, updating or removing apps, settings and secrets, sign-in methods, service accounts and
  access tokens. The locks on security Tables and audit trails stay as they are.
- Only a System Manager gives access in this change, so nobody gives more than they hold.
- A refused page or request names the job that would open it.
- The Why screen says which app, level, job, role or exception each right comes from.
- A site may change which jobs a level holds. The change is marked, stays on upgrade, and can be put back.
- The server holds to all of this on every route: a job's record rights are compiled into the same role and grant
  rows every route already reads, and a job's pages are guarded where their requests are answered.

The word on screen is "Job" for now and may change. It is kept in one place (`packages/shared/src/duty-word.ts`).
In code the identifier is `duty`, because `jobs.ts` is the background jobs.

## Not in this change (designed only)

- Ask For This Job: a refusal names the job but offers no button.
- Any other Admin job than the two above.
- Someone other than a System Manager giving access (with "you can't give more than you hold").
- Moving Tickets, Dash, Equipment or a client's apps to jobs.
- A site changing what one job holds (its grid). A site changes which jobs a level holds.
- Rows by team, store or "names me"; hiding columns by job; a delete inside an action; a preview of what an
  upgrade does to levels and jobs.

## Open questions for the owner

Listed in the pull request, each with a recommendation.
