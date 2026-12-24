-- #1812: someone from a company in the same group is neither a consultant nor a vendor, and a person from outside
-- can say what they do and where. As the External label (0169), all three describe only: they are read only while the
-- person is External, and never grant anything. A person already labelled keeps their label.
alter table featherbase.person drop constraint if exists person_external_label_known;
alter table featherbase.person add constraint person_external_label_known
  check (external_label is null or external_label in ('Consultant', 'Vendor', 'Group Company'));
update featherbase.column_def set choices = E'Consultant\nVendor\nGroup Company'
  where parent = 'Person' and column_name = 'external_label' and choices = E'Consultant\nVendor';

alter table featherbase.person add column if not exists external_position text;
alter table featherbase.person add column if not exists external_company text;

insert into featherbase.column_def (row_id, parent, position, column_name, label, column_type, reqd, "unique",
  read_only, hidden, in_list_view, tier, parenttype, parentfield, custom, description)
select gen_random_uuid()::text, 'Person', c.position, c.column_name, c.label, 'Data', false, false,
  false, false, false, 'basic', 'Table', 'columns', false, c.description
from (values
  (18, 'external_position', 'Position', 'For someone outside the organisation: what they do at their company. Shown while they are External; it never grants access.'),
  (19, 'external_company', 'Company', 'For someone outside the organisation: the company they work for. Shown while they are External; it never grants access.')
) as c (position, column_name, label, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'Person' and d.column_name = c.column_name);
