-- #1819: a Table's default view may be for one page of an app that shows it (`page`, "planner:mine"). Empty is the
-- Table's own.
alter table featherbase.table_view_default add column if not exists page varchar(200) not null default '';
drop index if exists featherbase.table_view_default_latest;
create index if not exists table_view_default_latest on featherbase.table_view_default (ref_table, page, created_at desc, row_id desc);
