-- ADR 0034: a page is a React component, not an HTML file. Its two columns say so: `source` is what everyone sees,
-- `draft_source` what its builder is still working on. A page saved as HTML before this keeps its text and says, when
-- opened, that it has to be written again.
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'featherbase' and table_name = 'page' and column_name = 'html') then
    alter table featherbase.page rename column html to source;
    alter table featherbase.page rename column draft_html to draft_source;
  end if;
end $$;
update featherbase.column_def set column_name = 'source', description = 'The component everyone sees.' where parent = 'Page' and column_name = 'html';
update featherbase.column_def set column_name = 'draft_source', description = 'The component being worked on. Publishing moves it to Published Page.' where parent = 'Page' and column_name = 'draft_html';
update featherbase.table_def set description = 'A screen saved as one React component and drawn inside Featherbase, with nothing deployed. It may place the platform''s own list and form.' where name = 'Page';
