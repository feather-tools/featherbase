-- #1589: an app's grants on a Table the instance doesn't have yet (another
-- app's), set aside until that Table is here. The install or upgrade that
-- brings it applies them and takes them off this list.
alter table featherbase.installed_app add column if not exists waiting_grants jsonb not null default '[]'::jsonb;
