## Why

Opened, the platform's dropdowns are different things (#1799). Most open the browser's own list, with no search and none of the platform's look; people, linked records and import targets each have a list of their own.

## What Changes

- A choice on any screen, in the Admin and in Tickets, opens one shared list: searchable when it is long, with a tick on the current choice and headings for groups.
- The lists of the linked-record and person pickers, and of a report's own pickers, have the same look.
- On a touch screen the device's own list stays.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `core-forms`: picking a choice.

## Impact

- **ui-kit:** `Select` draws its own list; `Dropdown` is the same control for a page with its own field style.
- **Tickets:** its choices use it (0.2.36). No data, address or permission changes.
