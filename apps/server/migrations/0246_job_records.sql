-- #1978: background jobs record only what happened, daily jobs have a time of
-- day, and a run whose server has gone is found.
--
-- Changes: A scheduled run with nothing to do leaves no record, a daily job has a time of day, and the ticket deadline check runs every 15 minutes instead of every minute.
-- Can be undone: yes. It adds what a job remembers; the version before runs the jobs at the new times.

-- A scheduled run with nothing to do writes no record; the job counts them.
alter table featherbase.scheduled_job add column if not exists quiet_runs bigint not null default 0;
-- A daily job's time of day, "HH:MM" by the site's clock. Empty: 06:00.
alter table featherbase.scheduled_job add column if not exists runs_at text;
-- While a job runs its worker stamps the queue row; a running row not stamped
-- for five minutes has lost its server (#978).
alter table featherbase.background_job add column if not exists heartbeat_at timestamp with time zone;
-- When this occurrence was first due, kept while a retry or a recovery moves
-- run_at, so the schedule's next time is still counted from it.
alter table featherbase.background_job add column if not exists due_at timestamp with time zone;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, c.parent, c.position, c.column_name, c.label, c.column_type, false, false, c.read_only, false, false, 'basic', 'Table', 'columns', false, c.description
from (values
  ('Scheduled Job', 3, 'runs_at', 'Runs At', 'Data', false,
   'For a daily job: the time of day it runs, as HH:MM on the 24-hour clock, in the site''s time zone. Empty means 06:00.'),
  ('Scheduled Job', 10, 'quiet_runs', 'Runs With Nothing To Do', 'Int', true,
   'How many scheduled runs found nothing to do since the last run that was recorded. Such a run leaves no record of its own.'),
  ('Background Job', 11, 'heartbeat_at', 'Last sign of life', 'Datetime', true,
   'While the job runs, its server stamps this every half minute. A running job not stamped for five minutes has lost its server and is run again.'),
  ('Background Job', 12, 'due_at', 'First due', 'Datetime', true,
   'When this run was first due, if a retry or a lost server has since moved its time.')
) as c(parent, position, column_name, label, column_type, read_only, description)
where not exists (select 1 from featherbase.column_def d where d.parent = c.parent and d.column_name = c.column_name);

-- Looking for a due job, and for a job's live entry, reads the few rows that
-- wait or run, never the whole table.
create index if not exists background_job_live on featherbase.background_job (run_at, created_at) where job_status in ('queued', 'running');
-- The Jobs page's queue list: the hundred jobs something last happened to.
create index if not exists background_job_updated on featherbase.background_job (updated_at);
-- Instance Health's last error per job, and a job's runs around a time.
create index if not exists job_execution_method_started on featherbase.job_execution (method, started_at);
-- The runs of one queue entry (the clean-up asks).
create index if not exists job_execution_job on featherbase.job_execution (job);

-- Fewer runs. A cadence an administrator changed is left as they set it.
update featherbase.scheduled_job set cadence = 'every 15 minutes', updated_at = now() where method = 'check_sla' and cadence = 'every minute';
update featherbase.scheduled_job set cadence = 'daily', updated_at = now() where method = 'link_roster' and cadence = 'hourly';

-- The people jobs run in this order each morning: jobs run one at a time, in
-- the order they fall due. A time someone set is left.
update featherbase.scheduled_job j set runs_at = t.runs_at
from (values
  ('link_roster', '06:00'),
  ('disable_leavers', '06:01'),
  ('refresh_leaver_sign_in', '06:02'),
  ('sync_org_chart_roles', '06:03'),
  ('sync_motherduck_accounts', '06:04'),
  ('purge_request_log', '06:05')
) as t(method, runs_at)
where j.method = t.method and j.runs_at is null;

update featherbase.scheduled_job set title = 'Remove Old Records',
  description = 'Removes records past their time, a few thousand at a go. Request Log: reads and job runs that succeeded after 30 days, everything else after 400 days. Job runs and finished jobs: those that worked after 30 days, failures, refusals and failed jobs after 400 days. A job that is waiting or running is never removed.'
where method = 'purge_request_log' and title = 'Purge The Request Log';

update featherbase.scheduled_job set
  description = 'Rebuild Leavers Who Can Still Sign In. It also runs after a leaver check or a roster link that changed someone. It changes nobody.'
where method = 'refresh_leaver_sign_in' and description = 'Rebuild Leavers Who Can Still Sign In. It also runs after each leaver check and roster sync. It changes nobody.';

update featherbase.scheduled_job set
  description = 'Give every current staff-roster row its person, sign-in link and employee code, and end the link of anyone the roster no longer marks current. Someone new can sign in before the next run: their first sign-in links them. Never deletes a person; ends nothing when a run would end implausibly many links.'
where method = 'link_roster' and description like 'Give every current staff-roster row its person, sign-in link and employee code before they sign in,%';
