## Why

A package's page can borrow the platform's own components (ADR 0030 §4). It can't yet borrow any component that reads or writes data, such as a record's tags or comments. Each one in the Admin reads through the Admin's own client. So each package would rebuild the same panel, and it would drift from the Admin's (#1653). The comments work (#1654) and the feature sessions after it need one way for a component to get its data, so that it works the same in the Admin and on any package's page.

## What Changes

- The UI kit names the few calls its components make: read, add, remove. The Admin hands it its own client. On a package's page the kit uses its own client, and the package declares nothing.
- On a package's page the kit's calls name every installed app at the version the page was loaded with, as the Admin does. A component can show any app's Table. A page from before an upgrade is refused and asked to reload, never shown data shaped for the new version.
- The kit's calls sign in as the page's own client does, so they act as the same account.
- After a change, every component on the page showing that data draws the new answer. The window regaining focus reads again.
- Tags is the first component moved: a record's tags look and work the same on a package's page as in the Admin.

## Capabilities

### New Capabilities

### Modified Capabilities

- `trusted-runtime-packages`: a package's page can show a record's tags, read and written as in the Admin.

## Impact

- UI kit: `platform.ts` (the calls, the provider, the page client, shared reads) and `Tags.tsx`, both in the one public list.
- SDK: `appClient` tells the kit how the page signs in.
- Admin: `components/Tags.tsx` becomes a thin wrapper. FormView is unchanged.
- Server: unchanged.
