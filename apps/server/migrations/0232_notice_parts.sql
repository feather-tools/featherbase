-- #1669: a notice keeps what happened in parts (notices.ts), so that its record is called by its name today, and is left
-- out for someone who can no longer open it. Notices already there keep their words, and get no kind but one.
alter table featherbase.notification_log
  add column if not exists kind character varying(140),
  add column if not exists body text,
  add column if not exists app character varying(140),
  add column if not exists page text,
  add column if not exists from_id character varying(140),
  add column if not exists acted_by character varying(140),
  add column if not exists question character varying(140);
update featherbase.notification_log set read = false where read is null;
alter table featherbase.notification_log alter column read set default false, alter column read set not null;
-- What an app's job told: its actor is `<app>.<job>`.
update featherbase.notification_log n set app = i.name from featherbase.installed_app i
  where n.app is null and starts_with(n.created_by, i.name || '.');
-- A newcomer who named someone (#1213): who told whom is read from the notice itself, which was about their Person, a
-- record few of those named may open.
update featherbase.notification_log set kind = 'Named', from_id = created_by, body = substr(subject, strpos(subject, ' · ') + 3), ref_table = null, ref_name = null
  where kind is null and ref_table = 'Person' and ref_name = created_by and starts_with(subject, 'Named you when asking for an account: ');

create index if not exists notification_log_newest on featherbase.notification_log (for_user, created_at desc, row_id desc);
create index if not exists notification_log_unread on featherbase.notification_log (for_user) where not read;
create index if not exists notification_log_question on featherbase.notification_log (question) where question is not null;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reference_table", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Notification Log', (select coalesce(max(position), 0) from featherbase.column_def where parent = 'Notification Log') + c.position,
  c.column_name, c.label, c.column_type, null, false, false, true, false, false, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'kind', 'Kind', 'Data', 'What happened: a question, an assignment, something an app says.'),
  (2, 'body', 'Second Line', 'Text', 'More about it, such as a reason.'),
  (3, 'app', 'App', 'Data', 'The app that sent it, or the app it is about.'),
  (4, 'page', 'Page', 'Data', 'The page it opens, where its app named one.'),
  (5, 'from_id', 'From', 'Data', 'The person it is from. Empty when it is from an app or from Featherbase.'),
  (6, 'acted_by', 'Done By', 'Data', 'The tester who did it, acting as the person it is from.'),
  (7, 'question', 'Question', 'Data', 'The question it is about.')
) as c(position, column_name, label, column_type, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'Notification Log' and d.column_name = c.column_name);
