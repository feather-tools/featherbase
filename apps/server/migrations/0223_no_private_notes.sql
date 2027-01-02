-- #1796: a note is read by everyone who can open its record, like any other comment. A note kept to its writer until now
-- ("Only me") becomes an ordinary one, and so does what hangs on it: its replies, its files and its edits. Which notes
-- those were is not kept, so going back a version cannot make them private again: docs/DEPLOY.md says to take a backup
-- first. Nothing else about a note changes, and nobody is told.
--
-- Changes: Private notes ("Only me") become readable by everyone who can open the record, with their replies and files.
-- Can be undone: no. Which notes were private is not kept.
drop policy if exists fc_select on featherbase.comment;
alter table featherbase.comment drop column if exists only_me;
create policy fc_select on featherbase.comment for select using (featherbase.fc_has_read('Comment'::text));
delete from featherbase.column_def where parent = 'Comment' and column_name = 'only_me';
