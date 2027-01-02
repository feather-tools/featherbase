-- #1891: one row for each time a person opened a view in an app: when it became ready, when it was last hidden or
-- left, and for how long it was on screen. The page reports it (packages/sdk/src/open-view.ts); the server says who,
-- and by its own clock when. A blank ready time means the page never said the view was ready; a blank end means no
-- ending was heard (a killed browser, a lost connection), and is never guessed.
-- Plain text columns, not Reference columns: a row here must never stop a person or a row being deleted.
--
-- Changes: Each time a person opens a view in an app is recorded: when it was ready, and for how long it was on screen.
-- Can be undone: yes. It only adds the record of openings.
create table if not exists featherbase.app_view (
  row_id character varying(140) not null primary key,
  created_by character varying(140) default 'Administrator' not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by character varying(140) default 'Administrator' not null,
  submission_status text default 'draft' not null,
  "position" integer default 0 not null,
  opened_at timestamp with time zone not null,
  person character varying(140) not null,
  person_name character varying(140),
  app character varying(140) not null,
  view character varying(140) not null,
  ready_at timestamp with time zone,
  ready_by text,
  visible_seconds integer default 0 not null,
  hidden_at timestamp with time zone,
  returned_at timestamp with time zone,
  ended_at timestamp with time zone,
  ended_by text,
  reports integer not null
);
alter table featherbase.app_view enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'featherbase' and tablename = 'app_view' and policyname = 'fc_select') then
    create policy fc_select on featherbase.app_view for select using (featherbase.fc_has_read('App View'::text));
  end if;
end $$;
create index if not exists app_view_opened on featherbase.app_view (opened_at);
create index if not exists app_view_person on featherbase.app_view (person, opened_at);
create index if not exists app_view_view on featherbase.app_view (app, view, opened_at);

insert into featherbase.table_def ("name", "module", "kind", "is_submittable", "id_pattern", "title_column", "sort_column", "sort_order", "track_changes", "description", "custom", "system", "created_by", "updated_by", "submission_status", "position", "label", "system_written", "decides_scope")
values ('App View', 'Core', 'table', false, 'hash', null, 'opened_at', 'desc', false,
        'Each time a person opened a view in an app: when it became ready, when they left it, and how long it was on screen. Written by the server; nobody edits it.',
        false, true, 'Administrator', 'Administrator', 'draft', 0, 'App Views', true, false)
on conflict ("name") do nothing;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "choices", "choice_labels", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'App View', c.position, c.column_name, c.label, c.column_type, c.choices, c.choice_labels::jsonb, false, false, true, false, c.in_list_view, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'opened_at', 'Opened At', 'Datetime', null, null, true, 'When the person opened it.'),
  (2, 'person_name', 'Person', 'Data', null, null, true, 'The name, at the time, of the person who opened it.'),
  (3, 'app', 'App', 'Data', null, null, true, null),
  (4, 'view', 'View', 'Data', null, null, true, 'What was opened, by the name its app gives it, such as a report''s key.'),
  (5, 'ready_at', 'Ready At', 'Datetime', null, null, true, 'When it finished loading. Blank: it never said it was ready.'),
  (6, 'ready_by', 'Ready By', 'Choice', E'said_ready\nloaded', '{"said_ready": "It said so", "loaded": "Its frame loaded"}', false, 'How ready was known. "Its frame loaded" is the weaker sign: the view may still have shown nothing.'),
  (7, 'visible_seconds', 'Seconds Visible', 'Int', null, null, true, 'How long it was on screen, without the time its tab was hidden.'),
  (8, 'hidden_at', 'Last Hidden At', 'Datetime', null, null, false, 'When its tab was last hidden. With no later return and no end, the person was not heard from again.'),
  (9, 'returned_at', 'Last Returned At', 'Datetime', null, null, false, 'When its tab was last shown again.'),
  (10, 'ended_at', 'Ended At', 'Datetime', null, null, true, 'When the person left. Blank: no ending was heard; it is not guessed.'),
  (11, 'ended_by', 'Ended By', 'Choice', E'left\nmoved_on', '{"left": "Left the page", "moved_on": "Opened something else"}', false, 'Left the page: closed, reloaded or went to another page. Opened something else: in the same page.'),
  (12, 'person', 'Person Id', 'Data', null, null, false, null),
  (13, 'reports', 'Reports Heard', 'Int', null, null, false, 'How many times the page reported on this opening; a later report replaces an earlier one.')
) as c(position, column_name, label, column_type, choices, choice_labels, in_list_view, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'App View' and d.column_name = c.column_name);
