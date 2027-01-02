-- #1977: one row per dataset an installed app declares, both kinds: when it
-- loads, and how its last try ended.
--
-- Changes: Every dataset an app declares is listed with when it loads, and one job loads both kinds in place of Refresh Datasets.
-- Can be undone: no. It removes the Refresh Datasets job and the columns the version before reads and writes.

create table if not exists featherbase.dataset (
  row_id character varying(140) not null primary key,
  created_by character varying(140) default 'Administrator' not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by character varying(140) default 'Administrator' not null,
  submission_status text default 'draft' not null,
  "position" integer default 0 not null,
  retired_at timestamp with time zone,
  retired_by character varying(140),
  retired_reason text,
  title text not null,
  app text not null,
  app_title text not null,
  data_source text,
  kept_as text not null check (kept_as in ('Table', 'JSON')),
  loads text not null check (loads in ('By Hand', 'Every Hour', 'Every 4 Hours', 'Daily')),
  runs_at text default '06:00' not null,
  next_load_at timestamp with time zone,
  last_loaded_at timestamp with time zone,
  row_count bigint,
  last_outcome text check (last_outcome in ('Loaded', 'No New Run', 'Refused', 'Failed')),
  last_tried_at timestamp with time zone,
  last_problem text,
  new_run_check boolean default false not null,
  run_key text,
  chosen boolean default false not null,
  problem_alerted boolean default false not null
);
alter table featherbase.dataset enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'featherbase' and tablename = 'dataset' and policyname = 'fc_select') then
    create policy fc_select on featherbase.dataset for select using (featherbase.fc_has_read('Dataset'::text));
  end if;
end $$;

insert into featherbase.table_def ("name", "module", "kind", "is_submittable", "id_pattern", "title_column", "sort_column", "sort_order", "track_changes", "description", "custom", "system", "created_by", "updated_by", "submission_status", "position", "label", "system_written", "decides_scope")
values ('Dataset', 'Core', 'table', false, 'prompt', 'title', 'title', 'asc', true,
        'The data each app reads from a warehouse or another database, and when it loads.',
        false, true, 'Administrator', 'Administrator', 'draft', 0, 'Datasets', false, false)
on conflict ("name") do nothing;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reference_table", "choices", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Dataset', c.position, c.column_name, c.label, c.column_type, c.reference_table, c.choices, c.reqd, false, c.read_only, c.hidden, c.listed, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'title', 'Dataset', 'Data', null, null, false, true, false, false, null),
  (2, 'app_title', 'App', 'Data', null, null, false, true, false, true, null),
  (3, 'kept_as', 'Kept As', 'Choice', null, E'Table\nJSON', false, true, false, true, 'Table: a read-only Table people can open. JSON: rows only the app''s own pages read.'),
  (4, 'loads', 'Loads', 'Choice', null, E'By Hand\nEvery Hour\nEvery 4 Hours\nDaily', true, false, false, true, 'When it loads by itself. With a new-run check, it loads only when the source has a new run.'),
  (5, 'runs_at', 'Daily At', 'Data', null, null, true, false, false, false, 'Used when it loads daily: the time of day, as HH:MM on the 24-hour clock, in the site''s time zone. It starts within a quarter of an hour of it.'),
  (6, 'next_load_at', 'Next Load', 'Datetime', null, null, false, true, false, false, null),
  (7, 'last_loaded_at', 'Last Good Load', 'Datetime', null, null, false, true, false, true, null),
  (8, 'row_count', 'Rows', 'Int', null, null, false, true, false, true, null),
  (9, 'last_outcome', 'Last Try', 'Choice', null, E'Loaded\nNo New Run\nRefused\nFailed', false, true, false, true, null),
  (10, 'last_tried_at', 'Last Tried', 'Datetime', null, null, false, true, false, false, null),
  (11, 'last_problem', 'Why The Last Try Failed', 'Text', null, null, false, true, false, false, null),
  (12, 'data_source', 'Data Source', 'Reference', 'Data Source', null, false, true, false, false, null),
  (13, 'new_run_check', 'Checks For A New Run', 'Check', null, null, false, true, false, false, 'Without this check, every load brings all its rows again.'),
  (14, 'run_key', 'Run It Holds', 'Data', null, null, false, true, true, false, null),
  (15, 'chosen', 'Chosen Here', 'Check', null, null, false, true, true, false, null),
  (17, 'app', 'App Identifier', 'Data', null, null, false, true, true, false, null),
  (16, 'problem_alerted', 'Problem Emailed', 'Check', null, null, false, true, true, false, null)
) as c(position, column_name, label, column_type, reference_table, choices, reqd, read_only, hidden, listed, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'Dataset' and d.column_name = c.column_name);

-- What installed apps declare today, each loading when it does today: a copy
-- by hand, a JSON dataset as Refresh Datasets was set on this site.
insert into featherbase.dataset (row_id, title, app, app_title, data_source, kept_as, loads, runs_at, next_load_at, new_run_check, chosen, run_key,
  last_loaded_at, row_count, last_outcome, last_tried_at)
select k.key, initcap(replace(d->>'name', '_', ' ')), a.name, coalesce(a.manifest->>'title', a.name), d->>'source', case when s.store = 'json' then 'JSON' else 'Table' end, l.loads, case when l.loads = 'Daily' then coalesce(j.runs_at, '06:00') else '06:00' end,
  -- The next load is when Refresh Datasets would next have run.
  case when l.loads <> 'By Hand' then coalesce((select min(run_at) from featherbase.background_job where method = 'refresh_datasets' and job_status = 'queued'), now() + interval '1 hour') end,
  d->>'runKey' is not null, s.store = 'json' and l.loads <> 'Every 4 Hours', c.last_run_key,
  active.activated_at, active.row_count, case when active.row_id is null then null else 'Loaded' end, active.activated_at
from featherbase.installed_app a
cross join lateral jsonb_array_elements(case when jsonb_typeof(a.manifest->'datasets') = 'array' then a.manifest->'datasets' else '[]'::jsonb end) d
cross join lateral (select coalesce(d->>'store', 'table') as store) s
cross join lateral (select a.name || '.' || (d->>'name') as key) k
left join featherbase.scheduled_job j on j.method = 'refresh_datasets'
cross join lateral (select case when s.store <> 'json' or not coalesce(j.enabled, false) then 'By Hand'
  when j.cadence in ('every minute', 'every 15 minutes', 'hourly') then 'Every Hour' when j.cadence = 'daily' then 'Daily' else 'Every 4 Hours' end as loads) l
left join featherbase.table_copy c on c.target_table = k.key
left join lateral (select row_id, activated_at, row_count from featherbase.dataset_snapshot where dataset = k.key and state = 'active' limit 1) active on true
on conflict (row_id) do nothing;

-- The run a copy holds is on its dataset now.
alter table featherbase.table_copy drop column if exists last_run_key;

-- One clock for both kinds replaces Refresh Datasets.
delete from featherbase.background_job where method = 'refresh_datasets' and job_status = 'queued';
delete from featherbase.scheduled_job where method = 'refresh_datasets';
insert into featherbase.scheduled_job (row_id, method, title, cadence, enabled, description)
values ('load_datasets', 'load_datasets', 'Load Datasets', 'every 15 minutes', true,
  'Starts the load of each dataset whose time has come. When each one loads is set on the dataset itself. Also removes what is left of a dataset no installed app declares.')
on conflict do nothing;
update featherbase.background_job set method = 'load_dataset', payload = (payload - 'table') || jsonb_build_object('dataset', payload->>'table')
where method = 'read_only_copy_load' and job_status = 'queued';

-- A load streams its rows straight into the database, so its fetch has no time
-- of its own, and no dataset ever had a source date.
delete from featherbase.column_def where parent = 'Dataset Snapshot' and column_name in ('source_as_of', 'fetch_ms');
alter table featherbase.dataset_snapshot drop column if exists source_as_of, drop column if exists fetch_ms;
