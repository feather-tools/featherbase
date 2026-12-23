## Context

Issue #1410. What pages are for, the three steps (minus, plus, your own) and what is left out are in `docs/plans/runtime-pages-design.md`; the lasting decision is ADR 0032. This file holds only the engineering decisions that would be costly to get wrong.

```mermaid
flowchart LR
  agent["Agent"] -- "save_page, edit_page" --> mcp["/mcp"] -- "the normal row save" --> api["HTTP API"]
  api -- "checks the tags" --> page[("Page: html, draft_html")]
  shell["Shell: header, draft bar"] -- "GET /api/pages/:name" --> api
  shell -- "the HTML, over a port" --> frame["Frame: the page"]
  frame -- "rows and actions, as the viewer" --> api
  frame -- "header buttons, address, toasts, errors" --> shell
```

## Decisions

### D1. The tags are custom elements over the kit's React components

`<fb-list>` draws the same `TableList` a package imports. Minus and plus are props of that component (`TableListShape`), so a package gets them too. A list that has been shaped does not read or save the person's own list settings for that Table: a filter left on in the Admin must not change what a page shows.

### D2. A page is drawn in a frame of the same origin

The frame loads the modules every package's page loads (ADR 0030) and signs in as the Admin does. It keeps a page's styles off the shell and gives each saved version a new document. It is not a wall (ADR 0032). The shell and the frame speak only about what the shell draws: the header's buttons, the address, toasts, links and errors.

### D3. A draft is a second column, and the status is worked out

`draft_html` sits beside `html`, so editing a published page never shows half a change to everyone. Publishing moves one to the other. `status` is Published once `html` holds something; nobody sets it. The save check reads the draft when there is one, so a published page whose Table has since changed does not stop the draft that puts it right.

### D4. An open page follows its row

The shell listens for the Page row's own change event and reads the page again. No reload and no polling.

### D5. The last problem comes only from a builder

A page's first error is kept on its row for the agent to read. It is taken only from someone who may build, because an agent acts on these words, and it is cleared by the next save.

## Risks

- **A page's script acts as whoever opens it.** Only System Managers write pages today. See ADR 0032.
- **An old JSON page in a developer's database** cannot be drawn. The migration sets that Table aside, never drops it.
