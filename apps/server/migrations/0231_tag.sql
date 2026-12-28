-- #1656: a tag is a row of its own, so that it is renamed once and can say when to use it. Each Table has its own tags;
-- tag_link says which rows carry one. Only System Managers read or change the rows (Tag), unless someone is given the
-- right; everyone else meets a tag through /api/tags, on rows they may read.
create table featherbase.tag (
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
  tag character varying(140) not null,
  ref_table character varying(140) not null,
  note text,
  tag_key text not null,
  constraint tag_ref_table_tag_key_key unique (ref_table, tag_key)
);
alter table featherbase.tag enable row level security;
create policy fc_select on featherbase.tag for select using (featherbase.fc_has_read('Tag'::text));

insert into featherbase.table_def ("name", "module", "kind", "is_submittable", "id_pattern", "title_column", "sort_column", "sort_order", "track_changes", "description", "custom", "system", "created_by", "updated_by", "submission_status", "position", "label", "system_written", "decides_scope", "search_columns")
values ('Tag', 'Core', 'table', false, 'hash', 'tag', 'tag', 'asc', true,
        'The tags people put on records. Changing one here changes it on every record that has it.',
        false, true, 'Administrator', 'Administrator', 'draft', 0, 'Tags', false, false, array['tag']);

insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "reference_table", "choices", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Tag', c.position, c.column_name, c.label, c.column_type, c.reference_table, null, c.reqd, false, c.read_only, c.hidden, c.in_list_view, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'tag', 'Tag', 'Data', null, true, false, false, true, 'The word people see. Changing it changes it on every record that has this tag.'),
  (2, 'ref_table', 'Used On', 'Reference', 'Table', true, false, false, true, 'The Table whose records it is for. Each Table has its own tags, so this stays as it is once the tag is made.'),
  (3, 'note', 'When To Use It', 'Text', null, false, false, false, true, 'Shown under the tag when someone picks one. Everyone who uses the tag can read it.'),
  (4, 'tag_key', 'Key', 'Data', null, false, true, true, false, 'The tag without capitals, spaces, hyphens and underscores: what makes two spellings one tag.')
) as c(position, column_name, label, column_type, reference_table, reqd, read_only, hidden, in_list_view, description);

-- Tags on rows of a Table that is gone: nothing shows them any more.
delete from featherbase.tag_link l where not exists (select 1 from featherbase.table_def d where d.name = l.ref_table);

-- One row for each tag a Table's rows carry, in the spelling most of them have.
insert into featherbase.tag (row_id, tag, ref_table, tag_key, created_by, updated_by, created_at)
select substr(md5(random()::text || ref_table || tag_key), 1, 10), mode() within group (order by tag), ref_table, tag_key,
  (array_agg(created_by order by created_at))[1], (array_agg(created_by order by created_at))[1], min(created_at)
from featherbase.tag_link group by ref_table, tag_key;

alter table featherbase.tag_link add column tag_id character varying(140) references featherbase.tag (row_id) on delete cascade;
update featherbase.tag_link l set tag_id = t.row_id from featherbase.tag t where t.ref_table = l.ref_table and t.tag_key = l.tag_key;
alter table featherbase.tag_link
  alter column tag_id set not null,
  drop constraint tag_link_pkey,
  add constraint tag_link_pkey primary key (ref_table, ref_name, tag_id),
  drop column tag,
  drop column tag_key;
create index tag_link_tag_idx on featherbase.tag_link (tag_id);
