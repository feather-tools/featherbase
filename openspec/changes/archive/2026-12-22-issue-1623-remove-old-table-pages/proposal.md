## Why

Table Settings now does everything the old Edit Columns and Permissions pages of a Table did: a column's pane changes its label, name, links and the title, Add Column adds one, and Who Can Use It saves each right at once. Two places to do the same thing is one too many. The owner agreed to replace the pages (#1623).

## What Changes

- The Edit Columns and Permissions pages of a Table, and their addresses, are removed. Pre-release, so nothing redirects.
- Merge's "Add it there first" opens the target's Table Settings, and "go back" opens the source's list.
- A refused retire or delete of a grant says to untick it under Who Can Use It on the Table's Settings.
- The specs that named the old pages name Table Settings.

## Capabilities

### Modified Capabilities

- `list-view`: a column's and a role's pane say what they offer, without comparing them with the old pages.
- `tables-and-fields`: columns are added, renamed and given a title on Table Settings; a platform table's Table Settings says its columns belong to the platform.
- `row-retirement`, `row-deletion`: a grant ends under Who Can Use It on the Table's Settings.

## Impact

- Admin: the two routes and their pages go; Merge's links and Copy setup's hint change.
- Server: the advice in a refused retire or delete of a grant.
