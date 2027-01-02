-- #2031: the set a dataset switches to a new run with, as its app names it;
-- null for one that switches on its own.
alter table featherbase.dataset add column if not exists switches_with text;
insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom")
select gen_random_uuid()::text, 'Dataset', 18, 'switches_with', 'Switches With', 'Data', false, false, true, true, false, 'basic', 'Table', 'columns', false
where not exists (select 1 from featherbase.column_def where parent = 'Dataset' and column_name = 'switches_with');
