## Context

Every app has its own page, its own layout and its own copy of React's tree; the platform must not reach into it. Two things of the platform's are on every app's page without the app asking: its bar (`<featherbase-bar>`, in every served document, drawing in its own shadow root with the platform's full stylesheet) and the UI kit's record links. The kit an app gets and the kit inside the bar are separate copies, so they share no React state.

```mermaid
flowchart LR
  subgraph page["An app's page"]
    app["The app's screens<br/>(kit record links)"]
    addr[("The page's address<br/>?open_table=…&open_row=…")]
    subgraph bar["The platform's bar"]
      links["Search, Recently Opened, Starred"]
      pane["Record pane"]
    end
  end
  app -- "a link to this page + the record" --> addr
  links --> addr
  addr -- "drawn from" --> pane
  pane -- "reads as the person" --> server["Featherbase server"]
```

## Decisions

### The pane lives in the platform's bar, not in the app's tree

The bar draws the pane in a shadow root of its own and makes room by giving the app's page a margin. Its content loads only when a record is first opened.

- **`SplitWithPane` around the app's screens.** Rejected: only the app can wrap its own tree, so every app would have to change, and one that forgot would send people to the Admin again. Tickets does not use the kit's `AppStart`, so there is no one place to add it.
- **The app's copy of the kit mounts the pane itself.** Rejected: a page with no kit part would have none, links in the bar and sidebar could not reach it, and an app's own stylesheet sits above the kit's and would restyle it.
- **Moving the app's content into a slot of `SplitWithPane`.** Rejected: it puts elements between the app's page and its children and breaks a grid or flex layout.

The pane keeps `SplitWithPane`'s sizes and its rule for a narrow window, and uses the kit's `DrillPane` frame, so it looks like the Admin's.

### The address is the only thing that passes between a link and the pane

A record link on an app's page is an ordinary link to the page it is on, plus the record. The bar takes a plain click on such a link and opens the pane without loading the page. New tabs, reloading and copying work because it is a real address.

- **A browser event, or a function shared on the window.** Rejected: a second way in beside the address, which a reload and a copied link would need anyway.
- **An address of its own, such as `/tickets/record/…`.** Rejected: apps own the paths under their root, and the app would not know which of its screens to draw behind the pane.

Each record opened is one step of the browser's history. An app that rewrites its address keeps the pane; one that moves to another page of its own closes it. An app's own mapping of Tables to pages (`RecordPagesProvider`) is offered on the window, so links inside the pane follow it too.

### Permissions stay on the server

The pane reads the record through the same calls as the Admin's form, as the signed-in person. A record the person may not read and one that does not exist give the same words. No route is added or loosened.
