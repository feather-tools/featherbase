-- #1661: anyone who can open a record may share it with one person. A share
-- can have a last day, and says whether an app gave it (setReaders replaces an
-- app's readers as a set, and must leave a person's shares alone).
alter table featherbase.share add column if not exists ends_on date;
alter table featherbase.share add column if not exists set_by_app boolean not null default false;

-- Until now an app's readers were told apart only by being read-only shares
-- with a person, on a Table an app owns or on a row whose readers an app is
-- recorded as setting. They keep being the app's.
update featherbase.share s set set_by_app = true
where s.person is not null and s.read and not coalesce(s.write, false) and not coalesce(s.share, false)
  and (exists (select 1 from featherbase.table_def d where d.name = s.share_table and d.owner_app is not null)
    or exists (select 1 from featherbase.activity_log l
      where starts_with(l.operation, left('row_readers_set ' || s.share_table || ' ' || s.share_name || ':', 140))));

-- The unused "may share on" tick: a share stops with the person it was given to.
alter table featherbase.share drop column if exists share;
delete from featherbase.column_def where parent = 'Share' and column_name = 'share';

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description", "default_value")
select gen_random_uuid()::text, 'Share', c.position, c.column_name, c.label, c.column_type, false, false, c.read_only, false, true, 'basic', 'Table', 'columns', false, c.description, c.default_value
from (values
  (9, 'ends_on', 'Ends after', 'Date', false, 'The last day it works, by the instance''s time zone. Empty: no end.', null),
  (10, 'set_by_app', 'Set by an app', 'Check', true, 'An app named this person as a reader, and takes it away itself.', '0')
) as c(position, column_name, label, column_type, read_only, description, default_value)
where not exists (select 1 from featherbase.column_def d where d.parent = 'Share' and d.column_name = c.column_name);

create index if not exists share_row on featherbase.share (share_table, share_name);

-- Today on the instance's own calendar. A time zone Postgres does not know
-- reads as UTC: a wrong setting must not stop every permission check.
create or replace function featherbase.instance_today() returns date language plpgsql stable as $$
declare zone text;
begin
  select value into zone from featherbase.single_value where table_name = 'System Settings' and field = 'time_zone';
  return (now() at time zone coalesce(nullif(zone, ''), 'UTC'))::date;
exception when invalid_parameter_value then
  return (now() at time zone 'UTC')::date;
end $$;

-- The one place that says whether a share counts. Every check of who may open
-- a row reads this view, never the table.
create or replace view featherbase.share_in_force with (security_invoker = true) as
select row_id, share_table, share_name, person, service_account, read, write, ends_on, set_by_app, created_by, created_at
from featherbase.share
where case when ends_on is null then true else ends_on >= featherbase.instance_today() end;
