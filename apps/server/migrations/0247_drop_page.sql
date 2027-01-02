-- #2041 (ADR 0032): no page is saved on a site at run time any more. Nothing reads the Page Table, so it is dropped with
-- its rows. Each live site's saved pages are listed before the deploy, and one still wanted is moved into an app first.
--
-- What points at the Table goes the way it does when a Table is deleted in the Admin (deleteTable in table-engine.ts):
-- a row that links to the Table is deleted, and a link to a row of any Table only forgets which Table it named. History
-- (system-written Tables, the request log) keeps the name.
delete from featherbase.file where ref_table = 'Page';
do $$
declare
  p record;
  naive text;
  rel regclass;
begin
  for p in
    select cd.column_name, td.name, td.physical_schema, td.physical_relation,
      exists (select 1 from featherbase.column_def l
              where l.parent = cd.parent and l.table_column = cd.column_name) as any_table_link
    from featherbase.column_def cd
    join featherbase.table_def td on td.name = cd.parent
    where cd.column_type = 'Reference' and cd.reference_table = 'Table'
      and cd.parent <> 'Page'
      and td.kind <> 'settings' and td.data_source is null and not td.system_written
  loop
    naive := lower(regexp_replace(p.name, '\s+', '_', 'g'));
    rel := to_regclass(case
      when p.physical_schema is not null and p.physical_relation is not null
        then format('%I.%I', p.physical_schema, p.physical_relation)
      else format('featherbase.%I', case naive when 'table' then 'table_def' when 'column' then 'column_def' else naive end)
    end);
    -- A view stores nothing of its own.
    continue when rel is null or (select relkind from pg_class where oid = rel) <> 'r';
    if p.any_table_link then
      execute format('update %s set %I = null where %I = ''Page''', rel, p.column_name, p.column_name);
    else
      execute format('delete from %s where %I = ''Page''', rel, p.column_name);
    end if;
  end loop;
end $$;

-- What names a Table without being one of its links.
delete from featherbase.starred_record where ref_table = 'Page';
delete from featherbase.share where share_table = 'Page';
delete from featherbase.saved_view where ref_table = 'Page';
delete from featherbase.glossary_link where link_table = 'Page';
delete from featherbase.user_settings where table_name = 'Page';
delete from featherbase.table_view_default where ref_table = 'Page';

-- Recently Opened: a page's own address, and the Table's list and rows.
delete from featherbase.user_event where starts_with(path, '/featherbase/admin/page/')
  or ref_key in ('list:Page', 'row:Page')
  or starts_with(ref_key, 'list:Page?') or starts_with(ref_key, 'list:Page/') or starts_with(ref_key, 'row:Page/');

-- An app's record of the grants it made forgets the ones that went with the Table.
update featherbase.installed_app set perms = coalesce((select jsonb_agg(value order by ordinality)
    from jsonb_array_elements(perms) with ordinality where exists (select 1 from featherbase.permission where row_id = value #>> '{}')), '[]'::jsonb)
  where jsonb_typeof(perms) = 'array'
    and exists (select 1 from jsonb_array_elements_text(perms) v where not exists (select 1 from featherbase.permission where row_id = v));

delete from featherbase.column_def where parent = 'Page';
delete from featherbase.table_def where name = 'Page';
drop table if exists featherbase.page;
-- The pages of an earlier form, which 0202 set aside on a developer's database.
drop table if exists featherbase.page_json_set_aside;
