-- #1829: an email of a site with no mail server is only stored in the Email Sink. Its Email Queue row says so. Rows
-- already there keep what they say: which of them left the site is not known.
--
-- Changes: An email of a site without a mail server says "Stored, not sent".
-- Can be undone: yes. It only adds that word.
update featherbase.column_def set choices = E'queued\nsent\nstored\nerror',
    choice_labels = coalesce(choice_labels, '{}'::jsonb) || '{"stored":"Stored, not sent"}'::jsonb
where parent = 'Email Queue' and column_name = 'send_status' and choices = E'queued\nsent\nerror';
