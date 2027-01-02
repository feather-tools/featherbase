-- #2001: two column types worked out from another Table each time a row is read, with nothing stored.
-- A Lookup shows a column (lookup_column) of the row a Reference column of its own Table (lookup_reference) points at.
-- A Count is how many rows of a Table (count_table) point at the row through a Reference column of that Table
-- (count_reference), those matching count_filters when it has any. Null on every other column.
--
-- Changes: A column can show a linked row's value, or count the rows that link to a row.
-- Can be undone: no. Once someone makes such a column, the version before can't show the Table it is on.
alter table featherbase.column_def add column if not exists lookup_reference text;
alter table featherbase.column_def add column if not exists lookup_column text;
alter table featherbase.column_def add column if not exists count_table text;
alter table featherbase.column_def add column if not exists count_reference text;
alter table featherbase.column_def add column if not exists count_filters jsonb;

-- The Column Table's own list of types, which its list and its filters read.
update featherbase.column_def set choices = choices || E'\nLookup\nCount'
  where parent = 'Column' and column_name = 'column_type' and choices not like '%Lookup%';
