-- #1654: a comment says what it is (a question, a note, a decision), can answer another in a thread, and a note can be
-- its writer's alone. A question's person, date and state are on the comment itself.
alter table featherbase.comment
  add column if not exists kind text not null default 'Comment',
  add column if not exists reply_to character varying(140),
  add column if not exists reply_as text,
  add column if not exists only_me boolean not null default false,
  add column if not exists asked_of character varying(140),
  add column if not exists needed_by date,
  add column if not exists question_state text,
  add column if not exists reminded_at timestamp with time zone;
create index if not exists comment_reply_to on featherbase.comment (reply_to) where reply_to is not null;
create index if not exists comment_asked_of on featherbase.comment (asked_of, question_state) where kind = 'Question';
create index if not exists comment_kind_writer on featherbase.comment (kind, created_by) where kind <> 'Comment';

-- reply_to and asked_of are plain ids, not links: a link to Person would narrow who reads a comment by who may read
-- that person, and a comment is read through its record alone.
insert into featherbase.column_def ("row_id", "parent", "position", "column_name", "label", "column_type", "choices", "default_value", "reqd", "unique", "read_only", "hidden", "in_list_view", "tier", "parenttype", "parentfield", "custom", "description")
select gen_random_uuid()::text, 'Comment', (select coalesce(max(position), 0) from featherbase.column_def where parent = 'Comment') + c.position,
  c.column_name, c.label, c.column_type, c.choices, c.default_value, false, false, c.read_only, c.hidden, c.in_list_view, 'basic', 'Table', 'columns', false, c.description
from (values
  (1, 'kind', 'Kind', 'Choice', E'Comment\nQuestion\nNote\nDecision', 'Comment', false, false, true, 'What the comment is.'),
  (2, 'reply_to', 'Reply to', 'Data', null, null, false, true, false, 'The comment this one answers; its thread is one level deep.'),
  (3, 'reply_as', 'Reply as', 'Choice', E'Answer\nAsk Again', null, false, true, false, 'What a reply does to the question it answers.'),
  (4, 'only_me', 'Only me', 'Check', null, null, false, false, false, 'A note only its writer sees.'),
  (5, 'asked_of', 'Asked of', 'Data', null, null, false, true, false, 'The person a question is with now.'),
  (6, 'needed_by', 'Needed by', 'Date', null, null, false, false, false, 'The day a question needs its answer.'),
  (7, 'question_state', 'Question', 'Choice', E'Open\nAnswered\nClosed', null, true, false, true, 'Whether a question is open, answered or closed.')
) as c(position, column_name, label, column_type, choices, default_value, read_only, hidden, in_list_view, description)
where not exists (select 1 from featherbase.column_def d where d.parent = 'Comment' and d.column_name = c.column_name);

-- Who passed a question to whom.
create table if not exists featherbase.question_pass (
  id bigint generated always as identity primary key,
  comment character varying(140) not null references featherbase.comment (row_id) on delete cascade on update cascade,
  from_person character varying(140) not null,
  to_person character varying(140) not null,
  words text,
  passed_at timestamp with time zone not null default now()
);
create index if not exists question_pass_comment on featherbase.question_pass (comment);
alter table featherbase.question_pass enable row level security;

-- The tickets a comment was turned into. A plain id: Tickets is a package, which an instance may not have.
create table if not exists featherbase.comment_ticket (
  comment character varying(140) not null references featherbase.comment (row_id) on delete cascade on update cascade,
  ticket character varying(140) not null,
  made_at timestamp with time zone not null default now(),
  primary key (comment, ticket)
);
alter table featherbase.comment_ticket enable row level security;

-- How much a record's conversation tells a person; no row means only when named.
create table if not exists featherbase.conversation_follow (
  ref_table character varying(140) not null,
  ref_name character varying(140) not null,
  person character varying(140) not null,
  mode text not null check (mode in ('Following', 'Only When Named', 'Muted')),
  updated_at timestamp with time zone not null default now(),
  primary key (ref_table, ref_name, person)
);
create index if not exists conversation_follow_person on featherbase.conversation_follow (person, mode);
alter table featherbase.conversation_follow enable row level security;

-- A note kept to its writer is nobody else's to read, over a direct connection too.
drop policy if exists fc_select on featherbase.comment;
create policy fc_select on featherbase.comment for select
  using (featherbase.fc_has_read('Comment'::text) and (not only_me or created_by = featherbase.fc_session_user()));

insert into featherbase.scheduled_job ("row_id", "created_by", "updated_by", "submission_status", "position", "method", "title", "cadence", "enabled", "description", "problem_alert_queued")
values ('remind_questions', 'Administrator', 'Administrator', 'draft', 0, 'remind_questions', 'Remind About Unanswered Questions', 'hourly', true,
        'Remind the person who asked and the person asked, once, about a question nobody answered by its date.', false)
on conflict ("row_id") do nothing;
