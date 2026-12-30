-- #1929: the sync writes an account only when something about it changed. "Last listed" moved every day for every account;
-- one that is not Removed is on MotherDuck's list, and a Removed one says since when.
alter table featherbase.motherduck_account drop column if exists last_listed_on;
delete from featherbase.column_def where parent = 'MotherDuck Account' and column_name = 'last_listed_on';
