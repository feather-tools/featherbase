-- #1759: which contents an import brought, so that the same file is recognised under another name. A digest of the
-- sheet, made by the page: nothing of its rows can be read from it. Imports from before this have none, and are
-- recognised by the file's name.
--
-- Changes: An import recognises a file it has already brought in, also under another name.
-- Can be undone: yes. It only adds what each import remembers.
alter table featherbase.import_log add column if not exists fingerprint text;

insert into featherbase.column_def (row_id, parent, position, column_name, label, column_type, reqd, "unique",
  read_only, hidden, in_list_view, tier, parenttype, parentfield, custom)
select gen_random_uuid()::text, 'Import Log', 17, 'fingerprint', 'fingerprint', 'Data', false, false,
  false, true, false, 'basic', 'Table', 'columns', false
where not exists (select 1 from featherbase.column_def where parent = 'Import Log' and column_name = 'fingerprint');
