## Why

The owner (23-Dec-2026, #1768): "Consistently, the sidebar keeps redrawing and kind of what is called flashing on and off again. […] I want the sidebar to be drawn only once and never refreshed unless something changes there."

Measured on main, in the built app: an app that keeps its place after a `?` loads its whole page again on each click of its own row. Between apps on a slow connection the sidebar goes away for a second or two, a top bar shows in its place, and then the sidebar returns and fills piece by piece.

## What Changes

- An app says `followsAddress: true` with its rows: its page follows Back and Forward by itself. The platform then moves it to any address under the app's root as Back and Forward would, with no page load, from its rows, the rail's menus, Recently Opened, Frequent, Starred and the command bar. An app that doesn't say it works as before.
- An app gives `null` for "not known yet": what the sidebar shows stays until it gives rows. An empty list still means there are none.
- A click changes only what changed: a row stays the same element when only its address or count changes, so it keeps the keyboard focus. The open row follows an app that moves its address by itself.
- Between apps the next page is not painted until the platform's frame is drawn, and the frame draws the sidebar itself, from the tab's memory, until the app's page places it. The memory also holds what the platform's own groups show.
- The Admin's notices (health, setup) sit over the page alone. Over the sidebar too, they pushed it down as they came.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `app-navigation`: moving inside an app from the sidebar; rows not known yet; the sidebar between apps.

## Impact

- **Shared, ui-kit:** `SidebarRows.followsAddress`; `setSidebarRows` and `useSidebarRows` take `null`.
- **Web:** the bar's way to an address, the frame's memory, the sidebar element, the Admin's first draw.
- **Server:** the bar's script in an app's served page holds the first paint.
- **Tickets:** nothing yet. Its own rows never load the page (`#` addresses); it can say `followsAddress` in one line, once its layout is settled, so a recent ticket doesn't either.
- **Not here:** one page for all apps, which is the only way to move between apps with no page load at all.
