-- #1765: which of an app's Tables were on the instance before it (#1524), so removing the app leaves them.
-- For an app installed before this was kept, a plainly named Table counts as made by the app only when it was made
-- in the same transaction as the installation. Any other stays, since nothing says the app made it.
alter table featherbase.installed_app add column if not exists adopted_tables jsonb not null default '[]'::jsonb;

update featherbase.installed_app a set adopted_tables = coalesce((
    select jsonb_agg(t.name order by t.name) from featherbase.table_def t
    where t.owner_app = a.name and position('.' in t.name) = 0 and t.created_at is distinct from a.installed_at), '[]'::jsonb)
  where a.runtime_package and a.adopted_tables = '[]'::jsonb;
