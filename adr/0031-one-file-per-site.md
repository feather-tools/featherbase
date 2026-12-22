# ADR 0031: One file per site, with its environments inside

**Status:** Accepted (owner, 22-Dec-2026) · **Date:** 2026-12-22 · **Supersedes in part:** [ADR 0014](0014-one-repo-for-platform-and-apps.md) (§1's `instances/<instance>/` folder and §2's two files) · **Issue:** [#1637](https://github.com/feather-tools/featherbase/issues/1637) · **Epic:** [#1629](https://github.com/feather-tools/featherbase/issues/1629)

## Context and Problem Statement

ADR 0014 gave each instance a folder of its own, `instances/<instance>/`, holding two files:
`instance.json` (the apps it runs) and `instance-settings.json` (base values with `local`, `dev`
and `prod` sections), and beside them the privacy notice and setup notes. No reason for the split
was written down. Every reader had to open both files, and a person had to keep them in step.

The word drifted too. `CONTEXT.md` said an instance is *one running copy*: one server, one database.
ADR 0014 used it for the whole setup that runs as local, dev, staging and production. One word for
two things made both harder to say.

## Decision

**A site is one file**, `sites/<site>.json`, in the repository of packages (a client's own
repository, or `client-apps/<client>/` inside the platform). Its full name stays
`<client>/<site>`, so Jeyarama's `sites/dash.json` is still `jeyarama/dash`.

```json
{
  "packages": ["dash", "platform:example-apps/tickets"],
  "settings": {},
  "environments": {
    "local": { "settings": {} },
    "dev": { "settings": {} },
    "staging": { "settings": {} },
    "production": { "settings": {} }
  },
  "madeUpData": "dash/scripts/seed-made-up.mts"
}
```

- **Site:** what people visit, with its packages and settings. **Environment:** one running copy of
  a site, with its own address and database. `CONTEXT.md` defines both and retires *Instance*.
- `packages` is the list `instance.json` called `apps`, named the same way
  (`tools/instance-apps.mjs`). `settings` applies everywhere; an environment lists only what differs.
- `production` replaces `prod`, so the section is named as `FEATHERBASE_ENV` and the host name it.
- Secrets stay out of the file, named as `{ "env": "NAME" }`. A value `{ "file": "<path>" }` is read
  from beside the site file, anywhere inside its repository, so the privacy notice and setup notes
  live in the repository's `docs/` and the site file points to the notice
  (`{ "file": "../docs/privacy-notice.md" }`). The image carries the site file and each file it names.
- One reader, `tools/site-file.mjs`, serves local start, the image build, `featherbase validate`,
  the deploy and `settings:apply` / `settings:export`.

**Unchanged:** when each part is read (packages when the site is built, settings at the end of the
pre-deploy), the fields an apply locks, `<client>/<site>` names, local database names
(`featherbase_<client>_<site>`), and the variable `FEATHERBASE_INSTANCE`, so no host variable changes.

**No support for both layouts.** A repository still holding `instances/` is refused by every
reader, with what to change. Pre-release, nothing outside the repositories depends on the old one.

## Consequences

- A change to a site's packages and its settings is one file, reviewed together.
- Each client repository moves its folders into site files once, by hand; the refusal says how.
  Jeyarama's production keeps its current layout until the owner moves it.
- The Admin screens do not use the word *site* for this: Jeyarama's packages have a Table called Site
  (a store location). The word is for files, commands and documents.
- Code names such as `resolveInstance` and `FEATHERBASE_INSTANCE` keep the older word. They are
  renamed when the code around them changes, not for the word alone.
