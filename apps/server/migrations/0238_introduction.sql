-- #1213: what someone new says of themselves at their first sign-in, for whoever gives them access. It is their own word:
-- a consultant's or vendor's goes onto their Person only once somebody has given them access. Only the server writes it.
--
-- Changes: What someone new says of themselves at their first sign-in is kept for whoever gives them access.
-- Can be undone: yes. It only adds what they said.
create table if not exists featherbase.introduction (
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
  person character varying(140) not null unique references featherbase.person (row_id) on delete cascade,
  they_are text not null check (they_are in ('Consultant', 'Vendor', 'New Joiner')),
  what_they_do text not null,
  company text,
  place text
);
alter table featherbase.introduction enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'featherbase' and tablename = 'introduction' and policyname = 'fc_select') then
    create policy fc_select on featherbase.introduction for select using (featherbase.fc_has_read('Introduction'::text));
  end if;
end $$;

insert into featherbase.table_def ("name", "module", "kind", "is_submittable", "id_pattern", "title_column", "sort_column", "sort_order", "track_changes", "description", "custom", "system", "created_by", "updated_by", "submission_status", "position", "label", "system_written", "decides_scope")
values ('Introduction', 'Core', 'table', false, 'hash', 'person', 'created_at', 'desc', false,
        'What someone new said of themselves at their first sign-in. Their own word, which gives no access.',
        false, true, 'Administrator', 'Administrator', 'draft', 0, 'Introductions', true, false)
on conflict ("name") do nothing;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reference_table", "choices", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Introduction', c.position, c.column_name, c.label, c.column_type, c.reference_table, c.choices, c.reqd, c.uniq, true, false, true, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'person', 'Person', 'Reference', 'Person', null, true, true, null),
  (2, 'they_are', 'They Are', 'Choice', null, E'Consultant\nVendor\nNew Joiner', true, false, null),
  (3, 'what_they_do', 'What They Do', 'Data', null, null, true, false, null),
  (4, 'company', 'Company', 'Data', null, null, false, false, null),
  (5, 'place', 'Store Or Office', 'Data', null, null, false, false, 'The one they work with, in their words.')
) as c(position, column_name, label, column_type, reference_table, choices, reqd, uniq, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'Introduction' and d.column_name = c.column_name);
