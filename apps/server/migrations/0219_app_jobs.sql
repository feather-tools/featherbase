-- #1772, reworked to the agreed design: an app is given, to a person or to a role, at a level; a level is a set of
-- jobs; one more job can be given beyond a level. In code a job is a "duty" (jobs.ts is the background jobs).
-- This replaces the first draft's three tables (0217), which no released site ever had: App Access held one person's
-- level, App Access Extra one person's one extra right, and App Level Change a level's grid of rights.
--
-- Changes: An app is given to a person or a role at a level, and a level is a set of jobs.
-- Can be undone: no. The version before does not know levels and jobs, so people lose the access they were given by them.
drop table if exists featherbase.app_access_extra;
drop table if exists featherbase.app_access;
drop table if exists featherbase.app_level_change;

-- What was given: an app at a level (kind 'level', thing the level), or one job (kind 'duty', thing the job).
create table if not exists featherbase.app_grant (
  holder_kind text not null check (holder_kind in ('person', 'role')),
  holder character varying(140) not null,
  app character varying(140) not null,
  kind text not null check (kind in ('level', 'duty')),
  thing character varying(140) not null,
  reason text,
  ends_on date,
  given_by character varying(140) not null,
  given_at timestamp with time zone default now() not null,
  primary key (holder_kind, holder, app, kind, thing)
);
alter table featherbase.app_grant enable row level security;
-- One level in an app for each person, and for each role.
create unique index if not exists app_grant_one_level on featherbase.app_grant (holder_kind, holder, app) where kind = 'level';
create index if not exists app_grant_app on featherbase.app_grant (app);

-- A site's own change to which jobs a level holds, kept as a difference from what the app says.
create table if not exists featherbase.app_level_change (
  app character varying(140) not null,
  level character varying(140) not null,
  duty character varying(140) not null,
  held boolean not null,
  changed_by character varying(140) not null,
  changed_at timestamp with time zone default now() not null,
  primary key (app, level, duty)
);
alter table featherbase.app_level_change enable row level security;

-- Worked out by the server (app-rights.ts), never edited: the jobs each level holds on this site, the app's own
-- with the site's changes on top, so the one query that says which roles a person holds can follow a level to its
-- jobs. A level with no job has one row with an empty job, so an app with levels is told from one without.
create table if not exists featherbase.app_level_duty (
  app character varying(140) not null,
  level character varying(140) not null,
  duty character varying(140) not null,
  primary key (app, level, duty)
);
alter table featherbase.app_level_duty enable row level security;
