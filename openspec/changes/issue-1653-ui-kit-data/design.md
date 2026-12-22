## Decisions

### Fresh after a change: topics, one store per client, heard across the window

A read names the topics it shows: `usePlatformRead(path, { topics: ['comments'] })`. A change names the topics it touched: `usePlatformChange()('comments')`. Every read sharing a topic is read again if it is shown, or marked stale and read again when it is next shown, drawing its last answer meanwhile. The comment panel, the Questions And Notes page and the sidebar count each read their own path, all under `comments`, so answering in one redraws the others.

- There is one store per client object, so the Admin's wrappers, each with its own provider around the Admin's `api`, share their reads.
- A change goes to the window as an event, so every store hears it: another client's, and the platform's bar on a package's page, which is a separate copy of the kit with the Admin's client.
- The window regaining focus reads every shown read again, once.
- `onPlatformChange` lets a screen that caches the same data in react-query drop it too.

*Rejected: react-query in the kit.* It would be a seventh platform module, with its own provider on every package page. The Admin's QueryClient still wouldn't see the kit's reads or the bar's. Topics give the cross-place refresh that comments need, with no cache shared between modules.

*Rejected: refreshing by path alone.* The three comment places read different paths, so a change could only reach them if the writer knew every one of them.

### The server decides who sees what; the page holds nothing to hide

A component shows exactly what its read answered and never filters it. A note marked Only Me, or a comment on a record the person can't open, is left out by the server. A page must not show two people's answers:
- the Admin's session being set or cleared calls `forgetPlatformReads`;
- the SDK changing how the page signs in drops the page store's answers;
- another tab changing the account reloads the page, and so does "View as has ended" (both as the Admin does).

*Rejected: fetching wider and hiding in the page.* What reaches the browser can be read by anyone with its developer tools.

### On a package's page the kit names every installed app's version

The kit's page client reads `/api/runtime_app_versions` once, at the page's first call, and sends them all in `X-Featherbase-App-Version`. That is the Admin's rule.

*Rejected: sending only the page's own app.* A call without an app's version is refused (409) once that app has had a migration. So a component showing another package's Table, say a Tickets page showing a Dash record's tags, would be refused.

*Rejected: no header.* That gives the same refusal for the page's own Tables. A probe on `other` upgraded with a migration got 409 for `/api/tags/…` and `/api/table/…` without the header, and 200 with it.

### The SDK tells the kit how the page signs in

`appClient(app, version, { storedSignIn })` calls the kit's `signPageCallsAs({ storedSignIn })`. The kit's calls then go by the cookie, or by the tab's stored sign-in ahead of it, as the page's own calls do. A component that reads before the SDK has set it reads by the cookie. When the SDK then changes the sign-in, those answers are dropped and what is shown is read again.

*Rejected: always the stored sign-in, or always the cookie.* Tasker, Tickets and Equipment send the stored sign-in, while Dash and Forecasting go by the cookie. Either fixed choice would let a browser holding two accounts read the page as one and the kit as the other. The SDK's one served module imports the kit already (for AppStart), so the call costs no extra load.
