## Decisions

### The kit keeps its own small read cache, not react-query

A kit component reads with `usePlatformRead(path)`. Every component on the page showing a path shares one GET. After a write the component calls `refresh()`, and every component showing that path redraws. The window regaining focus reads each shown path again, once.

*Rejected: react-query in the kit.* It would be a seventh platform module, with its own provider on every package page. The Admin's QueryClient still wouldn't see the kit's reads, so it buys no shared cache there. Tags and comments need only a shared read, a refresh after a write, and a refresh on focus. If an Admin screen also caches the same data in react-query, the kit component gives it an `onChange` and the Admin's wrapper invalidates.

### On a package's page the kit names every installed app's version

The kit's page client reads `/api/runtime_app_versions` once, at the page's first call, and sends them all in `X-Featherbase-App-Version`. That is the Admin's rule.

*Rejected: sending only the page's own app.* A call without an app's version is refused (409) once that app has had a migration. So a component showing another package's Table, say a Tickets page showing a Dash record's tags, would be refused.

*Rejected: no header.* That gives the same refusal for the page's own Tables. A probe on `other` upgraded with a migration got 409 for `/api/tags/…` and `/api/table/…` without the header, and 200 with it.

### The SDK tells the kit how the page signs in

`appClient(app, version, { storedSignIn })` calls the kit's `signPageCallsAs({ storedSignIn })`. The kit's calls then go by the cookie, or by the tab's stored sign-in ahead of it, as the page's own calls do.

*Rejected: always the stored sign-in, or always the cookie.* Tasker, Tickets and Equipment send the stored sign-in, while Dash and Forecasting go by the cookie. Either fixed choice would let a browser holding two accounts read the page as one and the kit as the other. The SDK's one served module imports the kit already (for AppStart), so the call costs no extra load.
