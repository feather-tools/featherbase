-- #1728: files put in a record's file column are private, opening for whoever may open the record. A column whose
-- files people see without opening its record says so: the site's logo (on the sign-in page, before anyone signs
-- in), a person's picture and a glossary picture. Set only by the platform's migrations and an app's manifest.
-- Files uploaded before stay as they are.
alter table featherbase.column_def add column if not exists public_files boolean not null default false;

update featherbase.column_def set public_files = true
where (parent, column_name) in (('System Settings', 'logo'), ('Person', 'user_image'), ('Glossary Term', 'picture'));
