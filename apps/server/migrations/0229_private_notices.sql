-- #1669: only you read your notices. The server holds everyone to that itself (mandatory-access.ts); this says the same
-- to a direct reader of the database, the Administrator included. No row changes.
drop policy if exists fc_select on featherbase.notification_log;
create policy fc_select on featherbase.notification_log for select
  using (featherbase.fc_has_read('Notification Log'::text) and for_user = featherbase.fc_session_user());
