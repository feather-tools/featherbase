## Context

The manager session delegated these choices (15-Dec-2026): "Pick the simplest form; record the choice in the PR as decided by the manager." Each is recorded here and in the PR.

## Decisions

### D1. The settings are the Table's own stored settings, under their stored names

A manifest declares `sort_column`, `sort_order` (`asc` or `desc`) and `track_changes` on a Table, the names the Table definition already stores and every list and history reader already reads. They join the Table definition, so the Admin's own Table API takes them too.

Rejected: writing them as metadata overrides, the Admin's layer. Overrides are kept apart from an app's definition on purpose (an upgrade never writes them), and there is no override for history.

### D2. A take-over applies the app's value for these three

The other properties of a Table an app takes over keep the instance's value (#1524). These three take the app's: the app's screens and jobs rely on the order and on history being kept. The difference is listed as before, so nothing changes unseen.

### D3. A later version changes them through one `alterTable` step

`{ kind: 'alterTable', table, from: {…}, to: {…} }`, naming only the settings it changes, like `alterColumn`. The upgrade preview lists it.

Rejected: no step, the manifest alone. Every upgrade replays its steps against the declaration it ships and refuses one that does not match.

### D4. An optional link is `optional_link: true` on a link column; it is plain until its Table exists

```mermaid
flowchart LR
  A[install or upgrade of any app] --> B{the linked Table exists?}
  B -- no --> C[column holds plain values]
  B -- yes --> D{each value names one of its rows?}
  D -- yes --> E[column becomes a link]
  D -- no --> F[stays plain; the activity log says how many values name no row; tried again next time]
```

The column is created plain (text, same label) while the Table it links to is absent. After every install and upgrade, each installed app's declared optional links whose Table now exists become links, using the text ⇄ link change a Table already supports (#911). The intent is read from the installed app's own declaration, so nothing new is stored.

Rejected: hiding the column until then (it hides values people typed); a link to a missing Table (every reader of a link would need a missing-Table case); a marker stored on the column (a migration and a second source of truth for what the declaration already says).

## Deferred

- A link that was made, when the other app is later uninstalled: today's rules for deleting a Table that is linked to apply.
