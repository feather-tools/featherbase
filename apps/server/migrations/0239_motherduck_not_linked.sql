-- #1945: why a MotherDuck login will never be linked to a person. Somebody who resigned and a vendor join the reasons, and
-- an External Consultant is a Consultant.
alter table featherbase.motherduck_account drop constraint if exists motherduck_account_outside_kind_check;
update featherbase.motherduck_account set outside_kind = 'Consultant' where outside_kind = 'External Consultant';
alter table featherbase.motherduck_account add constraint motherduck_account_outside_kind_check
  check (outside_kind in ('Resigned', 'Consultant', 'Vendor', 'Shared Login', 'Service Account'));
update featherbase.column_def set choices = E'Resigned\nConsultant\nVendor\nShared Login\nService Account',
  -- A label somebody chose stays.
  label = case label when 'Kind Of Login' then 'Why Not Linked' else label end,
  description = 'Why this account will never have a Person. Blank for an account that has one, or that nobody has reviewed yet.'
where parent = 'MotherDuck Account' and column_name = 'outside_kind';
