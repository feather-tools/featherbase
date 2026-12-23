-- #1757 (ADR 0034): an app made inside Featherbase. `sidebar` is what its builder put there: a list of pages and Tables,
-- in order, each with the label it shows. The row's id is the app's address, /featherbase/app/<id>. Only System
-- Managers read or write the rows; everyone else reaches an app through GET /api/made_apps/:name (src/made-apps.ts).
create table if not exists featherbase.app (
  row_id character varying(140) not null primary key,
  created_by character varying(140) default 'Administrator' not null,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null,
  updated_by character varying(140) default 'Administrator' not null,
  submission_status text default 'draft' not null,
  "position" integer default 0 not null,
  retired_at timestamp with time zone,
  retired_by character varying(140),
  retired_reason text,
  title text not null,
  description text,
  open_to text not null default 'Builders' check (open_to in ('Builders', 'Everyone')),
  sidebar jsonb not null default '[]'::jsonb
);
alter table featherbase.app enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'featherbase' and tablename = 'app' and policyname = 'fc_select') then
    create policy fc_select on featherbase.app for select using (featherbase.fc_has_read('App'::text));
  end if;
end $$;

insert into featherbase.table_def ("name", "module", "kind", "is_submittable", "id_pattern", "title_column", "sort_column", "sort_order", "track_changes", "description", "custom", "system", "created_by", "updated_by", "submission_status", "position", "label", "system_written", "decides_scope", "search_columns")
values ('App', 'Core', 'table', false, 'prompt', 'title', 'title', 'asc', true,
        'An app made inside Featherbase: its title, who it is open to, and the pages and Tables in its sidebar.',
        false, true, 'Administrator', 'Administrator', 'draft', 0, 'Apps Made Here', false, false, array['title'])
on conflict ("name") do nothing;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reference_table", "choices", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description", "default_value")
select gen_random_uuid()::text, 'App', c.position, c.column_name, c.label, c.column_type, null, c.choices, c.reqd, false, false, false, c.in_list_view, 'basic', 'Table', 'columns', false, c.description, c.default_value
from (values
  (1, 'title', 'Title', 'Data', null, true, true, 'The app''s name, where people switch between apps and at the top of its sidebar.', null),
  (2, 'description', 'Description', 'Text', null, false, false, 'What the app is for, in one line.', null),
  (3, 'open_to', 'Open To', 'Choice', E'Builders\nEveryone', false, true, 'Builders: only people who may build see it. Everyone: anyone signed in does; their roles still decide what they may read.', 'Builders'),
  (4, 'sidebar', 'Sidebar', 'JSON', null, false, false, 'The pages and Tables in the app''s sidebar, in order.', null)
) as c(position, column_name, label, column_type, choices, reqd, in_list_view, description, default_value)
where not exists (select 1 from featherbase.column_def d where d.parent = 'App' and d.column_name = c.column_name);
