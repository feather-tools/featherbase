-- #1997: what a call cost the database, on its Request Log row: how many queries it made, and how long it waited for
-- them. Empty on a row written before this, and on a click, which asks nothing.
--
-- Changes: The Request Log says how many database queries each call made, and how long it waited for them.
-- Can be undone: yes. It only adds the two numbers.
alter table featherbase.request_log add column if not exists queries integer, add column if not exists database_ms integer;

-- Beside "Took (ms)".
update featherbase.column_def set position = position + 2
  where parent = 'Request Log' and position > (select position from featherbase.column_def where parent = 'Request Log' and column_name = 'duration_ms')
    and not exists (select 1 from featherbase.column_def where parent = 'Request Log' and column_name = 'queries');

insert into featherbase.column_def (row_id, parent, position, column_name, label, column_type, reqd, "unique",
  read_only, hidden, in_list_view, tier, parenttype, parentfield, custom, description)
select gen_random_uuid()::text, 'Request Log', f.position + c.after, c.column_name, c.label, 'Int', false, false,
  true, false, true, 'basic', 'Table', 'columns', false, c.description
from featherbase.column_def f, (values
  (1, 'queries', 'Queries', 'How many times the call asked the database. A call that makes many is asking for rows one by one.'),
  (2, 'database_ms', 'Database Time', 'How much of the time the call took was spent waiting for the database.')
) as c(after, column_name, label, description)
where f.parent = 'Request Log' and f.column_name = 'duration_ms'
  and not exists (select 1 from featherbase.column_def d where d.parent = 'Request Log' and d.column_name = c.column_name);
