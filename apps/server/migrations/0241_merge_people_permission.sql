-- #1952: the right to merge one person's record into another. It is granted to a role on Person, as reading identifiers
-- is, and opens no Admin by itself. A System Manager has it already.
update featherbase.column_def set
  choices = choices || E'\nmerge',
  choice_labels = coalesce(choice_labels, '{}'::jsonb) || '{"merge": "Merge people"}'::jsonb
where parent = 'Permission' and column_name = 'operation' and choices !~ E'(^|\n)merge($|\n)';
