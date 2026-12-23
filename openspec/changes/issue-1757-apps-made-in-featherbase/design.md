## Context

ADR 0032 made a page one HTML file with five tags. It was fast to try, but it was a second way to write a screen: the apps are React on `@featherbase/ui-kit` and `@featherbase/sdk`, and a page agreed with users would be rewritten to ship. The owner (23-Dec-2026): "I want the code export to give React code. I want it to work as a replacement for the current app... we don't want a separate HTML version."

## Goals / Non-Goals

**Goals:** one way to write a screen; a page moves into an app's folder unchanged; an app is started and shaped inside Featherbase; a made app becomes code without losing its rows.

**Non-Goals:** a sandbox (pages are trusted, as apps are: ADR 0033); a visual page builder; uninstalling apps; phone layouts.

## Decisions

1. **A page is a TSX file with a default export.** It may import `react`, `@featherbase/ui-kit` and `@featherbase/sdk`: exactly what an app's build leaves to the platform (`PLATFORM_MODULES`). So the same file compiles in an app's folder. *Instead of* keeping the HTML tags beside it: two ways to write a screen is the trap this removes.
2. **The server compiles on save, with esbuild.** One call, tens of milliseconds, errors with lines. The page is compiled alone, never bundled, so no file of the server is read for it; what it imports is checked in the code that comes out. The output asks for its imports by name (`require`), and the frame answers with the copies it already holds, so there is one React and one kit. The compiled code is worked out again on reading, kept by the source's hash; it is not stored, so a platform upgrade cannot leave stale code. *Instead of* compiling in the browser: a 3 MB compiler in the frame, and a mistake would be found when a person looks, not when the agent saves.
3. **The page draws its own heading** with `PageHeader`, as an app's page does. The shell adds only the builder's bar (draft, publish, edit).
4. **The save check names Tables, not columns.** A Table named in `table="…"` or given to `useRows` and its siblings must be there. Columns are code now; a wrong one is said by the server when the page reads.
5. **An app made inside Featherbase is a row of a platform Table, App.** Its sidebar is a list of items, each a page or a Table. *Instead of* reusing Home Page: that is a group's landing page inside the Admin, and an app is what people switch between (ADR 0033).
6. **An app's address is `/featherbase/app/<name>/…`, mapped onto the Admin's routes.** Every Admin screen (list, record, Table builder, import) works inside the app with no second copy; the layout draws the app's sidebar in place of the Admin's. This is how "a person stays in the app" holds for made apps.
7. **Save As Code writes the manifest with the Tables' own names.** Installing adopts a Table of the same name that no app owns, with its rows (#1524), so the made app's data becomes the installed app's. Once it is installed, the made app of the same name gives way to it: the installed one is listed alone, and the made app's address says it is installed now. A new app cannot take an installed app's name.
8. **System Managers only** make and change apps and pages, as for pages today.

## Risks / Trade-offs

- A page of HTML saved under #1410 no longer draws → it is kept, and says it must be written again; a builder sees why.
- A page's code runs as the person looking → the same trust an app has; only System Managers save pages.
- The exported app needs a build → that is the point of the hand-over; the folder is the standard one.
