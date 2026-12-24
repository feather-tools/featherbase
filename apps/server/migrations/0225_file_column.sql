-- #1751, #1704: the file column a file on a record was put in: `payslip`, or `lines.slip` in a sub-table. Whoever may
-- not read that column neither sees nor opens the file, also after it left the column. Written by the platform only;
-- empty for a file put on the record itself, and for one stored before this until its record is next saved.
alter table featherbase.file add column if not exists ref_column varchar(255);
