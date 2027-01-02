---
name: featherbase-app
description: How to make and change an app for Featherbase - what the platform already gives it, the rules an app keeps, the `featherbase make:` commands that write its parts, and `featherbase doctor`, which says whether it is ready. Use before adding or changing anything in a folder that holds a featherbase.json.
---

# Making an app for Featherbase

This guide comes with `@featherbase/sdk`, so it is the guide of the platform version this repository is built against.
It is what we have as of now: when a real need conflicts with it, do the sensible thing and say so.

## What the platform gives you

An app declares its **Tables** in `featherbase.json`. From that alone Featherbase stores the rows, serves them, checks who may
reach them, keeps their history and comments, and draws a list and a form in the Admin. So first ask what is left to write:

| You need | Write |
|---|---|
| Something to record, listed and edited | A Table. No code, no endpoint, no form |
| A screen people stay in all day | A page: `RecordList` from `@featherbase/ui-kit` shows a Table with search, sort, groups, stars, the layouts Table, Board and Cards, changes in the row with Undo, and the open record beside it. It lists the first 500 rows, and has no filters or saved views yet: `where` gives it conditions it always keeps |
| One thing a person does that checks or changes more than one value | An **action** |
| A question one list cannot answer | A **read** |
| A rule every save must pass, wherever it comes from | A **validator** in `src/server.ts` (`export const validators = { 'app.table': … }`) |

## Make it with the commands

Run them in the repository, or in the app's folder. Each writes the declaration and the code together, with a test where there is
code. Each checks its own result with `featherbase validate`, and changes nothing when the result would not be valid.
`--json` prints what was done for a program. `--help` after any command says more.

```bash
featherbase make:app workshop --table repair title:Data:required stage:Choice:New,Done
featherbase make:table customer full_name:Data:required phone:Data
featherbase make:column repair customer:Reference:customer due:Date
featherbase make:action finish --table repair
featherbase make:read open_repairs --table repair
featherbase make:page --table repair
featherbase make:step new_title
```

A column is `name:Type`, then its choices or its Table, then `required`. The types are in the refusal you get for a wrong one.
What a command writes is a start: say what the action does, and change the words people read.

## Is it ready?

```bash
featherbase doctor --json
```

It runs the check of apps and sites, the versions and upgrade steps against the main branch, each app's typecheck and its tests.
Each finding has a `next`. `--quick` leaves out the tests, which need a Postgres database. Work is done when it passes, not before. Then look at it
as a person would: `featherbase start`.

## Rules an app keeps

1. **Only two packages of the platform.** Import from `@featherbase/ui-kit` and `@featherbase/sdk`, by the names they export; never by
   a path out of the app. `featherbase validate` refuses any other name. A test may also use `@featherbase/app-test-kit`.
2. **All reads and writes go through the server.** A page uses `appClient` from the SDK, or a kit component. An action uses
   `documents`, as the person who asks: they can do no more through it than they could by hand.
3. **Roles decide who may do what**, never which app asks. An app names its roles and grants under `permissions`.
4. **A version is never changed once others have it.** A changed declaration takes the next version and a step in `migrations`. The
   make commands add both. Never edit a step that is on the main branch: add another.
5. **The server module exports exactly what is declared**: one function for each action and read in `featherbase.json`, no more.
6. **Every record shown is a link.** Use `RecordLink`; plain text only where the viewer may not open it.
7. **The top bar and the sidebar are the platform's.** The page brings its content; the sidebar's rows are in `featherbase.json`.
8. **A person's choice is kept with `useSavedChoice`**, which follows them to every device, never in the browser's storage.
9. **Colours and sizes come from the kit** (`bg-canvas`, `text-ink`, `rounded-control`). Before drawing a part, look for it in the kit.
10. **Say "app"**, in what people read: not "package" or "module".

## Where things are

```text
featherbase.json         what the app holds: Tables, grants, actions, reads, sidebar, version, steps
src/server.ts            what the platform runs; src/actions/ and src/reads/ hold one file each
src/main.tsx, style.css  the page, when it has one; src/client.ts calls the app's reads and actions
platform-test/           tests on the platform's real server; each one's changes are undone
```

Types answer most questions: `RuntimeActionContext` and `RuntimeReadContext` in `@featherbase/sdk` say what a handler is given, and
`node_modules/@featherbase/ui-kit/src/index.d.ts` lists every part of the kit.
