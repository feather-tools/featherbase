-- #1922: a MotherDuck login is reviewed before it is linked. The email domains that count as the group's own, what a login
-- nobody in the company uses is, and which MotherDuck roles are for staff.
create table if not exists featherbase.group_email_domain (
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
  domain character varying(253) not null unique,
  description text,
  legal_company text not null
);
alter table featherbase.group_email_domain enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'featherbase' and tablename = 'group_email_domain' and policyname = 'fc_select') then
    create policy fc_select on featherbase.group_email_domain for select using (featherbase.fc_has_read('Group Email Domain'::text));
  end if;
end $$;

insert into featherbase.table_def ("name", "module", "kind", "is_submittable", "id_pattern", "title_column", "sort_column", "sort_order", "track_changes", "description", "custom", "system", "created_by", "updated_by", "submission_status", "position", "label", "system_written", "decides_scope")
values ('Group Email Domain', 'Core', 'table', false, 'hash', 'domain', 'domain', 'asc', true,
        'An email domain that belongs to one of the group''s companies. An address at any other domain is from outside. A company can have several.',
        false, true, 'Administrator', 'Administrator', 'draft', 0, 'Group Email Domains', false, false)
on conflict ("name") do nothing;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Group Email Domain', c.position, c.column_name, c.label, c.column_type, c.reqd, c.uniq, false, false, true, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'domain', 'Domain', 'Data', true, true, 'What comes after the @, such as example.com.'),
  (2, 'legal_company', 'Legal Company', 'Data', true, false, 'The company it belongs to, by its legal name.'),
  (3, 'description', 'Description', 'Text', false, false, 'What it is used for.')
) as c(position, column_name, label, column_type, reqd, uniq, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'Group Email Domain' and d.column_name = c.column_name);

alter table featherbase.motherduck_account add column if not exists outside_kind text
  check (outside_kind in ('External Consultant', 'Shared Login', 'Service Account'));
insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "choices", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'MotherDuck Account', 12, 'outside_kind', 'Kind Of Login', 'Choice', E'External Consultant\nShared Login\nService Account', false, false, false, false, true, 'basic', 'Table', 'columns', false,
  'Where no one person in the company uses it. Blank for an account that has a Person, or that nobody has reviewed yet.'
where not exists (select 1 from featherbase.column_def where parent = 'MotherDuck Account' and column_name = 'outside_kind');

-- Questions about a login are comments on its record.
insert into featherbase.metadata_override (row_id, table_name, column_name, property, value)
select 'MotherDuck Account-main-enable_discussion', 'MotherDuck Account', null, 'enable_discussion', 'true'
where not exists (select 1 from featherbase.metadata_override where table_name = 'MotherDuck Account' and column_name is null and property = 'enable_discussion');

insert into featherbase.column_def (row_id, parent, position, column_name, label, column_type, reqd, "unique", read_only, hidden, in_list_view, tier, parenttype, parentfield, custom, description)
select gen_random_uuid()::text, 'System Settings', 15, 'motherduck_staff_roles', 'MotherDuck roles for staff', 'Data', false, false, false, false, false, 'basic', 'Table', 'columns', false,
  'The MotherDuck roles only staff should have, separated by commas. The review warns about one on a login from outside.'
where not exists (select 1 from featherbase.column_def where parent = 'System Settings' and column_name = 'motherduck_staff_roles');
