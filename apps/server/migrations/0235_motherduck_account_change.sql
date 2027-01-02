-- #1919: why a MotherDuck account came or went. MotherDuck's own list says only that it did; the daily sync writes one row
-- here for each account it finds added, switched off, removed or back, and a person says who asked for it and why.
--
-- Changes: Each time a MotherDuck account is added, switched off or removed is kept, with who asked and why.
-- Can be undone: yes. It only adds the list of changes.
create table if not exists featherbase.motherduck_account_change (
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
  summary text not null,
  account character varying(140) not null references featherbase.motherduck_account (row_id),
  change_kind text not null check (change_kind in ('Added', 'Switched Off', 'Removed', 'Back')),
  found_on date,
  reason text check (reason in ('Left', 'Shared Login', 'No Longer Needed', 'Security', 'Needs Access', 'Other')),
  details text,
  asked_by character varying(140) references featherbase.person (row_id),
  our_team boolean not null default false,
  ticket text
);
create index if not exists motherduck_account_change_account on featherbase.motherduck_account_change (account, created_at);
alter table featherbase.motherduck_account_change enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'featherbase' and tablename = 'motherduck_account_change' and policyname = 'fc_select') then
    create policy fc_select on featherbase.motherduck_account_change for select using (featherbase.fc_has_read('MotherDuck Account Change'::text));
  end if;
end $$;

insert into featherbase.table_def ("name", "module", "kind", "is_submittable", "id_pattern", "title_column", "sort_column", "sort_order", "track_changes", "description", "custom", "system", "created_by", "updated_by", "submission_status", "position", "label", "system_written", "decides_scope")
values ('MotherDuck Account Change', 'Core', 'table', false, 'hash', 'summary', 'created_at', 'desc', true,
        'Each time a MotherDuck account was added, switched off, removed or came back: who asked for it, and why.',
        false, true, 'Administrator', 'Administrator', 'draft', 0, 'MotherDuck Account Changes', false, false)
on conflict ("name") do nothing;

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reference_table", "choices", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'MotherDuck Account Change', c.position, c.column_name, c.label, c.column_type, c.reference_table, c.choices, c.reqd, false, c.read_only, false, c.in_list_view, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'summary', 'Change', 'Data', null, null, true, true, true, 'The account and what happened to it.'),
  (2, 'account', 'Account', 'Reference', 'MotherDuck Account', null, true, true, false, null),
  (3, 'change_kind', 'What Happened', 'Choice', null, E'Added\nSwitched Off\nRemoved\nBack', true, true, false, 'As the sync found it in MotherDuck''s list.'),
  (4, 'found_on', 'Found On', 'Date', null, null, false, true, true, 'The day the sync found it. Blank: it was so before changes were kept.'),
  (5, 'reason', 'Reason', 'Choice', null, E'Left\nShared Login\nNo Longer Needed\nSecurity\nNeeds Access\nOther', false, false, true, 'Blank: nobody has said yet.'),
  (6, 'asked_by', 'Asked By', 'Reference', 'Person', null, false, false, true, 'Who asked for the change.'),
  (7, 'details', 'Details', 'Text', null, null, false, false, false, 'What somebody reading this later should know. Needed where the reason is Other.'),
  (8, 'our_team', 'Our Team Made It', 'Check', null, null, false, false, false, 'Then there should be a ticket for it.'),
  (9, 'ticket', 'Ticket', 'Data', null, null, false, false, true, 'The number of a ticket, or a link to it.')
) as c(position, column_name, label, column_type, reference_table, choices, reqd, read_only, in_list_view, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'MotherDuck Account Change' and d.column_name = c.column_name);

-- The accounts already gone or switched off, one change each, for somebody to explain by hand (owner, 30-Dec-2026). Those
-- still in use get none.
insert into featherbase.motherduck_account_change (row_id, summary, account, change_kind, found_on)
select substr(md5('motherduck-change-' || a.row_id), 1, 10), a.username || ' · ' || k.kind, a.row_id, k.kind, a.removed_on
from featherbase.motherduck_account a
cross join lateral (select case a.account_status when 'Removed' then 'Removed' else 'Switched Off' end as kind) k
where a.account_status in ('Removed', 'Deprovisioned')
  and not exists (select 1 from featherbase.motherduck_account_change c where c.account = a.row_id);
