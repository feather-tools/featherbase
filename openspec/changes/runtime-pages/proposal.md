## Why

A custom screen in Featherbase is code today: it is drawn as a prototype, rebuilt in React, and reaches people only after CI, a merge and a deploy. Twice in November the rebuilt screen lost what had been agreed in the prototype, and each time users waited an hour or more with nothing real to react to (#1410). The owner wants the pace of a Claude artifact: describe a screen, see it inside Featherbase with real rows, and change it in seconds.

## What Changes

- A **page**: one HTML file saved in Featherbase and drawn inside its shell. Nothing is deployed to add or change one, and a window that has it open shows the change by itself.
- A page places the platform's own list and form with a tag each. It can take named pieces off them (minus) and add buttons and columns to them (plus). Beyond that it can draw anything with its own HTML, style and script, and still save rows and run actions through the platform.
- A page is trusted, as a package is. It runs as the person looking, and the server's permissions decide what they may read and change.
- The tags are checked when a page is saved, and a wrong one is refused with every mistake and its line. The page's script is not checked; what goes wrong when a builder opens it is kept for the agent that wrote it.
- A change is a draft beside the published page until it is published. Only people who may build see a draft.
- A published page is listed beside the Tables of its group.
- An agent connected for a person builds pages through the same door. A Table an agent makes can be placed in a group, beside its pages.

The design is in `docs/plans/runtime-pages-design.md`. An agent looking at its page, going back to an earlier version, and moving a page between sites come in later changes.

## Capabilities

### New Capabilities

- `runtime-pages`: screens saved as HTML, drawn inside Featherbase, read and saved as the person looking.

### Modified Capabilities

None. The agent tools are new ones; no promise in `agent-access` changes.

## Impact

- **Server:** one new platform Table (`Page`) with its migration and a check that runs on save; read routes for pages; the empty document a page is drawn in; the Home Pages answer lists a group's pages.
- **MCP:** six new tools (`page_guide`, `list_pages`, `get_page`, `save_page`, `edit_page`, `publish_page`); `create_table` takes an optional `module`.
- **Shared:** what the tags are, their check, and the guide an agent reads.
- **ui-kit:** `TableList` can lose pieces and gain columns and buttons; a new `TableForm`.
- **Web:** the page's screen at `/featherbase/admin/page/<name>`, the code of its frame, and a "Pages" card on a Home Page.
- **Dependencies:** none added.
