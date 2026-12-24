## Why

The platform can keep a person's own choice so it follows them to every device, but only one card in Tickets uses it. Every other page keeps its choices in one browser with code of its own, and an improvement made in the platform doesn't reach the apps (#1800).

## What Changes

- One ready-made piece in the UI kit, `useSavedChoice`, remembers a choice. A page uses it like ordinary page state, with a name and a start value, and declares nothing. It works the same in the Admin and on any app's page.
- A page opens with the choice in place. Until a browser that has never seen it gets the answer, it shows the start value.
- Quick changes keep the last one. A choice that couldn't be saved stays on the screen and is saved again later.
- A choice may be kept per list or per record. The oldest ones make room, so they never fill the store.
- In the Admin these follow the person to every device: the sidebar open or collapsed (in every app too), the table builder's view, the access page's layout, the system group in All Tables, the last place in a warehouse, what they pinned or turned down on Home, a turned-down offer to save a view, and my activity or the team's.
- Tickets' Rules card uses the same piece. `choice` and `saveChoice` leave the sdk: there is one way to keep a choice.
- A check stops a new page of the platform from keeping a person's choice in the browser by hand, and `featherbase validate` shows a client's app where it does.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `personal-preferences`: the Admin's choices too, in place as the page opens, never lost, and kept per list or record.
- `admin-ui-feedback`, `app-navigation`: the collapsed sidebar follows the person to every device.
- `dashboards-and-home-pages`: a pinned routine, and the team view, follow the person to every device.
- `external-data-sources`: the place last picked in a warehouse follows the person, and a link no longer changes it.

## Impact

- Server: the choices' two routes. One answers all of an app's choices at once; the other can keep one per list or record. The store is the same. No migration.
- `@featherbase/ui-kit`: `useSavedChoice`. `@featherbase/sdk`: `choice` and `saveChoice` go.
- Tickets: a new version.
- Choices already kept in a browser are not carried over; each starts once from its start value.
