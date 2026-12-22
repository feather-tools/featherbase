-- tick-in-list: a yes/no column whose value is changed by a tick in the list.
alter table featherbase.column_def add column if not exists tick_in_list boolean not null default false;
