-- PERM-007: a grant limited to own rows may also count the people a row names.
-- Permission gets a second Sub-table column on the Table that already holds a
-- grant's listed columns, so a renamed column is followed by its id and a
-- removed one takes its row with it (the grant then covers fewer rows). Every
-- grant there is keeps an empty list: the creator alone, as before.
--
-- Changes: Access to a person's own rows can also cover the rows that name them.
-- Can be undone: no. Once someone uses the choice, the version before takes it for a limit on columns, and people see
-- something else than they should.
insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "row_table", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Permission', (select coalesce(max("position"), 0) + 1 from featherbase.column_def where parent = 'Permission'),
  'person_columns', 'Own rows also name them in', 'Sub-table', 'Permission Column', false, false, false, false, false, 'basic', 'Table', 'columns', false,
  'For a grant limited to own rows: columns that link to a person. A row that names someone in one of them is theirs too.'
where not exists (select 1 from featherbase.column_def where parent = 'Permission' and column_name = 'person_columns');
