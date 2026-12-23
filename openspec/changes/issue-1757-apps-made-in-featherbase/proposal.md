## Why

A screen can be saved and changed while people look at it (#1410), but it was an HTML file with tags of its own, and the apps people use are React. Every agreed screen would have been written a second time. And there was no way to start an app inside Featherbase: an app began as a folder, a build and an install.

The owner wants one path (#1757): make an app inside Featherbase, land in its own workspace, add pages, Tables and imports with Featherbase's own screens, iterate with nothing deployed, then save it as code that takes its place.

## What Changes

- **BREAKING** A page is one React component, not an HTML file. The tags `<fb-list>`, `<fb-form>`, `<fb-action>`, `<fb-column>`, `<fb-record>` and the script object `fb` go. Pages saved as HTML are kept but must be written again.
- The server compiles a page when it is saved, and refuses by line what does not compile, an import a page may not make, and a Table that is not there.
- `@featherbase/sdk` gains what a page reads and saves with, the same in a saved page and an app's page.
- A platform Table, App: an app made inside Featherbase, with its sidebar. It is in the app switcher and opens at its own address; a person stays in it.
- Save As Code: the app as a folder that builds and installs, and takes the made app's place with its Tables and rows.

## Capabilities

### New Capabilities

- `made-apps`: an app made inside Featherbase, its workspace and sidebar, and saving it as code.

### Modified Capabilities

- `runtime-pages`: a page is a React component; what a save refuses changes with it.

## Impact

- Server: `page-code.ts` (esbuild, a new dependency of the server), `controllers/page.ts`, `pages.ts`, the page tools of `/mcp`, migrations for Page's columns and the App Table, `made-apps.ts`, the app catalog.
- Web: the page frame, the shell's page, the router (an app's address), the Admin layout's sidebar, the app switcher.
- Packages: `shared` (the guide and starter), `sdk` (page hooks), `ui-kit` (a change made outside React reaches every list).
- ADR 0034 supersedes ADR 0032 in part.
