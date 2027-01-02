-- #1896: the files a comment was written about: their File ids. The files themselves are on the record, as any other, and
-- open as it does; the comment only says which it speaks of. Plain ids, not links: a file may be removed.
--
-- Changes: A comment can say which of the record's files it is about.
-- Can be undone: yes. It only adds what a comment remembers.
alter table featherbase.comment add column if not exists files jsonb;
insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Comment', (select coalesce(max(position), 0) + 1 from featherbase.column_def where parent = 'Comment'),
  'files', 'Files', 'JSON', false, false, false, true, false, 'basic', 'Table', 'columns', false, 'The files on the record this comment is about.'
where not exists (select 1 from featherbase.column_def where parent = 'Comment' and column_name = 'files');
