-- #1951: a line or two, in plain words, about who a person is ("Brother of the managing director; based in the Kochi
-- office"). Optional. It describes only: no rule reads it, it grants nothing, and it is no part of the line a person is
-- chosen or listed by. It sits after the names on the form.
--
-- Changes: A person can have a line or two about who they are.
-- Can be undone: yes. It only adds the description.
alter table featherbase.person add column if not exists description text;

update featherbase.column_def set position = position + 1
  where parent = 'Person' and position > (select position from featherbase.column_def where parent = 'Person' and column_name = 'display_name')
    and not exists (select 1 from featherbase.column_def where parent = 'Person' and column_name = 'description');

insert into featherbase.column_def (row_id, parent, position, column_name, label, column_type, reqd, "unique",
  read_only, hidden, in_list_view, tier, parenttype, parentfield, custom, description)
select gen_random_uuid()::text, 'Person', f.position + 1, 'description', 'Description', 'Text', false, false,
  false, false, false, 'basic', 'Table', 'columns', false,
  'A line or two about who they are, in plain words. Shown under their name on their own record. It never grants access.'
from featherbase.column_def f where f.parent = 'Person' and f.column_name = 'display_name'
  and not exists (select 1 from featherbase.column_def where parent = 'Person' and column_name = 'description');
