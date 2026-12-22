## Why

The platform already tells open Admin pages when a row changes, but a package's page has no way to listen. Two people on one ticket see old data until they reload. Issue #1672, part of the epic #1653.

## What Changes

- A package's page asks for a record or a list to stay current with one option on the kit's read, `live: { table, row }`. It declares nothing. A page that keeps its own data has the same thing as a hook, `usePlatformLive`.
- A person is told only about rows they may read, decided by the server at each change: someone who loses read access hears nothing more, and a row shared with someone is theirs to hear about while the share holds and not once it ends. View as and signing out close the connection, as in the Admin.
- A dropped connection reconnects and reads again what the page shows, so a change made while it was down is not missed. A page the server turns away as signed out is not knocked on again every second. Both hold for the Admin too.
- The kit's Tags use it, so a tag added elsewhere shows at once. A tag change tells pages watching that one record.

## Capabilities

### New Capabilities

- `live-updates`: pages, the Admin's and a package's, stay current with what each person may read.

### Modified Capabilities

None.

## Impact

- UI kit: the realtime client moves in from the Admin (the subpath `./realtime`); `PlatformCalls.listen`; the `live` read option and `usePlatformLive`.
- Server: a row channel and its events for someone who may not read the Table are decided by the row read the API serves; tag changes publish on the row's channel.
- Admin: its realtime client is the kit's; it reads again after a reconnect, and gives the kit its socket.
