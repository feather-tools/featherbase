# ADR 0034: A page is a React component, and an app can be made inside Featherbase

**Status:** Proposed · **Date:** 2026-12-23 · **Supersedes in part:** [ADR 0032](0032-a-runtime-page-is-one-html-file.md) (what a page is written in; its frame, draft and publish, and trust stand) · **Issue:** [#1757](https://github.com/feather-tools/featherbase/issues/1757)

## Context and Problem Statement

ADR 0032 made a runtime page one HTML file with five tags of its own. It gave the speed that was wanted: a screen saved and changed while people look, with nothing deployed.

But the apps people use are React, built on `@featherbase/ui-kit` and `@featherbase/sdk`. A page agreed with users as HTML would be written a second time to ship, and the tags were a second, smaller way to say what the kit already says. The owner, 23-Dec-2026: "this is a way for us to do a quick prototype, and then the real thing has to fit with the rest of the platform. Since the rest of the platform already is in React, we don't want a separate HTML version."

He also asked for the step before a page: to make an app inside Featherbase, work in "its own workspace", and when done "export this as code".

## Decision

1. **A page is one React component in one file** (TypeScript and JSX), with a default export. It imports only `react`, `@featherbase/ui-kit` and `@featherbase/sdk`: what an app's page may import. The HTML tags and the script object `fb` are removed.
2. **The server compiles a page when it is saved** and refuses, by line, a file that does not compile, any other import, and a Table that is not there. The frame of ADR 0032 draws the compiled component with the platform's own copies of React, the kit and the SDK.
3. **Minus and plus are the list's own settings** (`without`, `where`, `columns`, `extraColumns`, `rowActions`), the same in a page and in an app.
4. **An app can be made inside Featherbase**: a row of the platform Table App, with a sidebar of pages and Tables. It is one of the apps people switch between, and a person stays in it (ADR 0033).
5. **A made app is saved as code**: the standard app folder, with each page the same file. Installing it adopts the Tables by name with their rows, and the installed app takes the made app's place.

## Consequences

- One way to write a screen. What is agreed with users is what ships.
- A page needs a compile, so the server depends on esbuild. A save still answers in well under a second.
- A page's mistakes in a column's name are found when it runs, not when it is saved. The server still refuses a Table that is not there.
- Pages saved as HTML no longer draw. They are kept, and say they must be written again.
- Pages and apps are trusted code that runs as the person looking. Only System Managers may save them.

## Alternatives considered

- **Keep HTML pages beside React pages.** Two ways to write one screen, and the export would translate one into the other: where detail is lost.
- **Translate HTML to React at export.** The translation is the rewrite this avoids, done by a program instead of a person.
- **Compile in the browser.** A large compiler in every page's frame, and a mistake found when a person looks instead of when the agent saves.
