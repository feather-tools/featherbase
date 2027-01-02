-- #1772: rights inside an app. Each person has a list of apps, and one level in each (App Access). A level is a
-- named set of rights the app declares: what its holders may do with the app's records, and which of its actions they
-- may use. A site may change a level (App Level Change) and may allow one person one more thing (App Access Extra),
-- with a reason. The server compiles levels into Permission rows, so every route enforces them the same way.
--
-- Changes: Makes room for what each person may do inside an app. The migration 0219 replaces it at once.
-- Can be undone: yes. It only adds empty tables, which the version before never reads.
create table if not exists featherbase.app_access (
  person character varying(140) not null,
  app character varying(140) not null,
  level character varying(140) not null,
  reason text,
  ends_on date,
  given_by character varying(140) not null,
  given_at timestamp with time zone default now() not null,
  primary key (person, app)
);
alter table featherbase.app_access enable row level security;
create index if not exists app_access_app on featherbase.app_access (app);

create table if not exists featherbase.app_access_extra (
  person character varying(140) not null,
  app character varying(140) not null,
  kind text not null check (kind in ('record', 'action')),
  thing character varying(140) not null,
  verb text not null check (verb in ('view', 'add', 'edit', 'delete', 'use')),
  reach text not null default 'all' check (reach in ('own', 'all')),
  reason text not null check (btrim(reason) <> ''),
  ends_on date,
  given_by character varying(140) not null,
  given_at timestamp with time zone default now() not null,
  primary key (person, app, kind, thing, verb)
);
alter table featherbase.app_access_extra enable row level security;

create table if not exists featherbase.app_level_change (
  app character varying(140) not null,
  level character varying(140) not null,
  kind text not null check (kind in ('record', 'action')),
  thing character varying(140) not null,
  verb text not null check (verb in ('view', 'add', 'edit', 'delete', 'use')),
  value text not null check (value in ('no', 'own', 'all')),
  changed_by character varying(140) not null,
  changed_at timestamp with time zone default now() not null,
  primary key (app, level, kind, thing, verb)
);
alter table featherbase.app_level_change enable row level security;
