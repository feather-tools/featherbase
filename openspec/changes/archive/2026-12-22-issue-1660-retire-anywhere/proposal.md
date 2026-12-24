## Why

A package can retire a record from its own page, but it has no way to bring one back, and no ready part that asks for the reason or says who retired it. Those screens live only in the Admin (#1660, part of #1653). A package that needs them would have to build its own, which would drift from the Admin's.

## What Changes

- The UI kit gets the Admin's retirement parts: the Retired badge, the line saying who retired the record, when and why, the question asking for a reason, and bringing the record back.
- `RecordRetirement` puts them together for a package's page. The package names the Table, the record and its title, and declares nothing else.
- The Admin shows the same parts, where it has them now.
- The SDK's client for a Table gets `reactivate`, beside the `retire` it already has. It uses the same server route as the Admin, with the same rule.
- What a person may do to a record says no to retiring and bringing back a record that its app or the settings file holds. The server already refused those; now the button isn't offered either.
- Who may retire a record or bring it back does not change.

## Capabilities

### New Capabilities

### Modified Capabilities

- `row-retirement`: retiring and bringing back work on any package's page, and are offered only where they would be accepted.

## Impact

- UI kit: a new `Retirement.tsx`, in the one public list.
- SDK: `reactivate` on a Table's client.
- Admin: `components/RowRetirement.tsx` becomes a thin wrapper.
- Server: the record's capabilities only. No migration.
