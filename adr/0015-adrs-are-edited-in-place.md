# ADR 0015: ADRs are edited in place; the process comes from the shared template

**Status:** Accepted · **Date:** 2026-10-31 · **Changed:** 28-Dec-2026 (#1866) · **Supersedes:** [ADR 0014](0014-one-repo-for-platform-and-apps.md)'s OpenSpec schema line; [ADR 0010](0010-openspec-change-workflow.md)'s choice of schema · **Issue:** [#753](https://github.com/siraj-samsudeen/featherbase/issues/753) · **Template:** siraj-samsudeen/intent-driven-with-human-control#2

> **28-Dec-2026 change (#1866).** Point 1 said the opposite: an accepted ADR was never edited, and a
> changed decision was a new ADR. So ADR 0030 went on saying "package" and "module" after ADR 0033
> had dropped the words, and an agent sent to ADR 0030 took them up. The owner, 28-Dec-2026: "ADRs can
> be edited - that suits this repo better." Both are now one,
> [ADR 0037](0037-apps-are-trusted-and-not-walls.md). The other points here are unchanged.

## Context

ADR 0014 made ADRs editable: an ADR that stopped matching the code was
corrected in place with a dated note, and deleted once its content lived
somewhere better. It also had OpenSpec run on the owner's own schema,
`intent-driven-with-human-control`, which ADR 0010 adopted.

On 31-Oct-2026 featherbase's process moved into a shared template,
siraj-samsudeen/intent-driven-with-human-control, which every project takes
through Copier. The template uses upstream's `intent-driven` schema unchanged,
so upstream's updates can be pulled. That schema has a rule of its own: ADRs
live in a top-level `adr/` folder and are never edited once accepted. A
project that patches the schema to keep its own rule has to patch it again on
every update, so featherbase first took the rule as it was. Since 28-Dec-2026
it keeps its own rule in `CLAUDE.md` § Project instead, with no patch.

## Decision

1. **ADRs are edited in place, so each subject has one current ADR.** When a
   decision changes, edit the ADR that holds it, and add a short dated note of
   what changed and why. A new ADR is for a new subject. An ADR whose content
   now lives elsewhere is deleted, and what cites it is pointed to the new
   place; git keeps it. This overrides the shared process, which says an
   accepted ADR is never edited.
2. **ADRs live in `adr/`** at the repository root, beside `openspec/`.
3. **The process comes from the template.** Skills, the OpenSpec schema and
   `openspec/config.yaml` arrive through `copier update`, with featherbase's
   values in `.copier-answers.yml`. A process change is made in the template
   and pulled here. New changes use upstream's `intent-driven` schema, and the
   mode a change is built in stays session state, as before.
4. **One worktree per issue.** Each issue is built in its own worktree, on
   branch `issue-<n>-<change-name>`, with its own `.env` (database and ports).
   The manager session stays on `main`. This replaces the earlier rule of a
   plain branch in the main checkout, with worktrees only for real parallel
   work.

The rest of ADR 0014 stands.

## Consequences

- An ADR says what is in force now. Its dated notes say what changed, and git
  has every earlier text.
- ADRs written between 31-Oct-2026 and 28-Dec-2026 may still be replaced in
  part by a later one, named in the later one's `Supersedes:`. They are brought
  up to date when their subject is next changed.
- Featherbase carries no schema patch, so an upstream schema update applies
  cleanly. The shared process and the schema still say "never edited";
  `CLAUDE.md` § Project wins here.
- Several sessions can work at once without sharing a database or ports.

## Options considered

| Option | Why not |
|---|---|
| Never edit an accepted ADR (this ADR, until 28-Dec-2026) | The old ADR can't say it was replaced, so a reader sent to it follows a dropped decision |
| Never edit, except one line at the top that points to the newer ADR | Turned down by the owner, 28-Dec-2026. A decision would still be spread over several ADRs |
| Edit in place, by patching the template's schema text here | Every `copier update` would have to re-apply the patch. A rule in `CLAUDE.md` § Project needs none |
