-- #1813: the name people know someone by, where it is not in their staff record. Optional: with none, their Full Name
-- reads as before. It has the rights of Full Name (meta.ts), and nothing that brings staff in writes it.
alter table featherbase.person add column if not exists display_name text;

update featherbase.column_def set position = position + 1
  where parent = 'Person' and position > (select position from featherbase.column_def where parent = 'Person' and column_name = 'full_name')
    and not exists (select 1 from featherbase.column_def where parent = 'Person' and column_name = 'display_name');

insert into featherbase.column_def (row_id, parent, position, column_name, label, column_type, reqd, "unique",
  read_only, hidden, in_list_view, tier, parenttype, parentfield, custom, description)
select gen_random_uuid()::text, 'Person', f.position + 1, 'display_name', 'Display Name', 'Data', false, false,
  false, false, false, f.tier, 'Table', 'columns', false,
  'What people call them, where that is not their Full Name. They then read as "Display Name (Full Name)". Whoever may read or change the Full Name may read or change this.'
from featherbase.column_def f where f.parent = 'Person' and f.column_name = 'full_name'
  and not exists (select 1 from featherbase.column_def where parent = 'Person' and column_name = 'display_name');
