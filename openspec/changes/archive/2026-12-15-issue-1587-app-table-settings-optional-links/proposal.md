## Why

Apps taking over an instance's master data (#1524) need two things the platform can't give them yet (#1587). A Table they take over keeps however its list happened to be sorted and whether it kept history, even where the app depends on another setting. And an app whose column links to another app's Table can't be installed until that other app is, even when the link is only a convenience.

## What Changes

- **An app declares three Table settings**: the column its list sorts by, the sort order, and whether the Table keeps a history of changes. Install applies them; a later version changes them through an upgrade step that its preview lists.
- **A take-over applies them.** Unlike the other properties of a Table it takes over, these three take the app's value. The difference is still listed in the catalog entry and the activity log.
- **An optional link.** A link column that points at another app's Table may be marked optional. Without that Table, the app installs and the column holds plain values. Once the Table exists, after any install or upgrade, the column becomes a link, provided each value names one of its rows. Until then the column stays plain, and the activity log says why.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trusted-runtime-packages`: an app declares its Tables' order and history; a take-over applies them; an app's link to another app's Table can be optional.

## Impact

- Server: `table-engine.ts` (the three settings are part of a Table's definition), `table-adoption.ts` (a take-over applies them; an optional link to an absent Table is created plain), `runtime-migrations.ts` (an `alterTable` upgrade step; `addColumn` creates an optional link plain), a new `optional-links.ts` (a plain column becomes a link once its Table exists), `apps.ts` and the upgrade apply (run that after each install and upgrade).
- No migration: the three settings are columns the Table definition already stores.
