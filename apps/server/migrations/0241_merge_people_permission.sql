-- #1952: the right to merge one person's record into another. It is granted to a role on Person, as reading identifiers
-- is, and opens no Admin by itself. A System Manager has it already.
--
-- Changes: A role can be given the right to merge one person's record into another.
-- Can be undone: no. Once a role has the right, the version before does not know what it means.
update featherbase.column_def set
  choices = choices || E'\nmerge',
  choice_labels = coalesce(choice_labels, '{}'::jsonb) || '{"merge": "Merge people"}'::jsonb
where parent = 'Permission' and column_name = 'operation' and choices !~ E'(^|\n)merge($|\n)';
