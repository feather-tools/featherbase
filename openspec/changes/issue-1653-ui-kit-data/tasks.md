## 1. Tests first

- [x] 1.1 The kit's calls on their own: the page client names every app's version once; a refusal's words and status; one read shared by every component, redrawn after a refresh; focus reads again once
- [x] 1.2 Scenario: a record's tags on a package's page and in the Admin

## 2. UI kit

- [x] 2.1 `platform.ts`: PlatformCalls (get, post, patch, put, delete, upload), PlatformRefusal (status, type, fields), PlatformProvider, the page client (versions retried, View as and account-change reloads), `signPageCallsAs`, `usePlatformRead` with topics, `usePlatformChange`, `onPlatformChange`, `forgetPlatformReads`, one store per client
- [x] 2.3 The Admin forgets the kit's answers when its session is set or cleared
- [x] 2.2 Tags moves to the kit; the Admin's `components/Tags.tsx` wraps it with its api

## 3. SDK

- [x] 3.1 `appClient` tells the kit how the page signs in

## 4. Review fixes

- [x] 4.1 Tags asks the row's capabilities, keeps its controls in `<Writes>`, and shows a refused remove
- [x] 4.2 `upload({ file, table, row, private = true })`; `platformCallsOf` for a client whose upload takes the form
- [x] 4.3 The page's own app at its code's version, through `signPageCallsAs`
- [x] 4.4 The Admin names its client for the kit (`platformCallsForThisPage`); no wrapper per component
- [x] 4.5 Tests that fail when the SDK call, either forget in the Admin, the stale-answer guards or the version header go
