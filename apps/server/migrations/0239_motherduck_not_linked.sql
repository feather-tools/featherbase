-- #1945: why a MotherDuck login will never be linked to a person. Somebody who resigned and a vendor join the reasons, and
-- an External Consultant is a Consultant.
--
-- Changes: A MotherDuck login that will never be linked says why: resigned, consultant, vendor, shared login or service account. An External Consultant becomes a Consultant.
-- Can be undone: no. The version before can no longer mark a login as an External Consultant.
alter table featherbase.motherduck_account drop constraint if exists motherduck_account_outside_kind_check;
update featherbase.motherduck_account set outside_kind = 'Consultant' where outside_kind = 'External Consultant';
alter table featherbase.motherduck_account add constraint motherduck_account_outside_kind_check
  check (outside_kind in ('Resigned', 'Consultant', 'Vendor', 'Shared Login', 'Service Account'));
update featherbase.column_def set choices = E'Resigned\nConsultant\nVendor\nShared Login\nService Account',
  -- A label somebody chose stays.
  label = case label when 'Kind Of Login' then 'Why Not Linked' else label end,
  description = 'Why this account will never have a Person. Blank for an account that has one, or that nobody has reviewed yet.'
where parent = 'MotherDuck Account' and column_name = 'outside_kind';

-- A resigned person's account that MotherDuck has active again: nobody has decided about it since, so it is not linked by
-- its email. Kept on the account, for nothing else says so by itself: the change Back can be explained without a decision,
-- and does not say what the account was marked.
alter table featherbase.motherduck_account add column if not exists came_back_on date;
insert into featherbase.column_def (row_id, parent, position, column_name, label, column_type, reqd, "unique", read_only, hidden, in_list_view, tier, parenttype, parentfield, custom, description)
select gen_random_uuid()::text, 'MotherDuck Account', 13, 'came_back_on', 'Back After Resigned', 'Date', false, false, true, false, false, 'basic', 'Table', 'columns', false,
  'The day the sync found it active again though it was marked Resigned. Blank once somebody has decided about it.'
where not exists (select 1 from featherbase.column_def where parent = 'MotherDuck Account' and column_name = 'came_back_on');

-- A ticket may be a link, and a link may be longer than one line of Data.
update featherbase.column_def set column_type = 'Text' where parent = 'MotherDuck Account Change' and column_name = 'ticket' and column_type = 'Data';
