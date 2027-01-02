## Context

The owner decided on 1-Jan-2027 to rebuild the insides of `@featherbase/ui-kit` on shadcn/ui, in its Base UI style, keeping the package, its public names and the look. This is the first slice: the set-up, and one question window. The decisions below are the ones with a real alternative; [ADR 0038](../../../adr/0038-the-ui-kit-is-built-on-shadcn-ui.md) records them.

```mermaid
flowchart LR
  App["An app's page"] -->|"@featherbase/ui-kit, by name"| Kit
  Admin["The Admin"] --> Kit
  subgraph Kit["@featherbase/ui-kit"]
    Public["Public parts: ConfirmDialog, LeaveWarning, ..."] --> Private["src/ui: shadcn/ui's files, restyled (private)"]
    Private --> Base["Base UI"]
    Private --> Tokens["The kit's colour names (shadcn's names point at them)"]
  end
```

## Decisions

### 1. A window is drawn where it stands and lifted into the browser's top layer

shadcn/ui, as shipped, moves a window to the end of `<body>`. Here the window stays where React drew it, and its cover is lifted into the top layer (the Popover API, as `TopLayer.ts` already does for four hand-made windows).

- Inside a shadow root (the bar, the sidebar, an open record) the end of `<body>` has none of the platform's styles; in place, the window keeps them with nothing to configure.
- The top layer is over every z-index, so pinned headings and an app's frames cannot cover it (#1290).
- View as finds write controls by the part of the page they sit in; in place, a question asked from a write part is still inside it.

Rejected: moving it to `<body>`, or to a container each screen names. Each needs a setting per shadow root and a second mechanism to carry the View as mark, and a z-index contest with whatever an app pins.

### 2. shadcn's files are private; its colour names are pointers

shadcn/ui's files live in `src/ui/`, restyled to the kit's tokens on the way in, and are never exported: an app's page loads the kit from the platform at run time, so copying a component's source into each app (shadcn's usual way) would freeze a copy per app. shadcn's colour names (`background`, `popover`, `primary`) are defined as pointers to the kit's own in a file of their own, so there is one palette, and dark and an app's accent re-value a shadcn file like everything else.

Rejected: adopting shadcn's palette and renaming ours. Every mockup drawn with the look kit, and every app, names the kit's colours.

## Risks / Trade-offs

- Two copies of the kit on one page (the bar's and the app's), each with a question open at once: closing one un-hides the page behind the other from a screen reader ([Base UI #6211](https://github.com/mui/base-ui/issues/6211)). Rare, and the keyboard is still held; not handled.
- A browser without the Popover API draws the cover as a fixed layer at z-index 50, as before this change.
