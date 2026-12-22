-- #1650: a person's star on a record. One row per person per record, so a star
-- follows a renamed record and goes with a deleted one, and stars can be counted
-- per Table. `place` is the person's own order: the highest is on top.
create table if not exists featherbase.starred_record (
  person varchar(140) not null,
  ref_table varchar(140) not null,
  ref_name text not null,
  place integer not null,
  created_at timestamptz not null default now(),
  primary key (person, ref_table, ref_name)
);
create index if not exists starred_record_row on featherbase.starred_record (ref_table, ref_name);
