-- needs-column: a column that needs another column of its Table filled first
-- names it here (an assignee that needs the project); null for every other
-- column. Judged on every save (needs-column.ts).
--
-- Changes: A column can wait until another column is filled.
-- Can be undone: yes. It only adds the choice.
alter table featherbase.column_def add column if not exists needs_column text;
