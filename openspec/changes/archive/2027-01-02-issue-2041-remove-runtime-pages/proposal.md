## Why

A runtime page is a screen saved on a site at run time as HTML, through agent tools, and drawn in a frame of its own with a look of its own. It stood in for a prototype while prototyping was slow. It is a second way to make a screen, beside an app's code made of the UI kit's parts, and it was never finished. The owner, 02-Jan-2027: "Let's remove this whole concept of runtime pages." (#2041)

## What Changes

- **BREAKING**: no page is saved on a site at run time. The `Page` Table, its six agent tools (`page_guide`, `list_pages`, `get_page`, `save_page`, `edit_page`, `publish_page`), its address in the Admin, its frame and its look are gone, and so are the places that listed pages: the Pages card on a Home Page, the command bar, and a page's title in Recently Opened.
- A migration drops the Table with its rows, and what points at it: its access, stars, shares, files, views and choices, and the links to pages in Recently Opened. History and the request log keep the name.
- What an agent is promised about `create_table`'s group moves to `agent-access`; nothing about it changes.
- ADR 0032 now says a screen is code in an app, and why the earlier decision was reversed.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `runtime-pages`: removed whole.
- `agent-access`: takes over the requirement that an agent files a new Table in a group.

## Impact

- An app's own React pages, Home Pages, Dashboards, Datasets and prototypes are unchanged.
- `GET /api/pages`, `GET /api/pages/:name`, `POST /api/pages/:name/problem` and `GET /featherbase/page-frame` answer as any address that is not there; `GET /api/home_pages` no longer carries each module's `pages`.
- Migration 0247 removes rows for good. Each live site's saved pages are listed before its update, and the migration is rehearsed on a restored snapshot.
