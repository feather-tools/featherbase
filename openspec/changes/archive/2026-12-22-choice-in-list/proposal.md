## Why

A to-do list built from a definition file alone has one Status column of several choices, such as Open, WIP, Waiting and Done. Today a person can change it only by opening the task. #1623 made every yes/no column a tick changed straight from the list, but a tick suits only a yes/no: with seven statuses, unticking has to guess which one to go back to. A person wants to pick the status in the list, from the column's own choices, and get on with the next task.

## What Changes

- Every choice column a list shows (other than the column that names the row) is changed in place: the cell shows the current value, and picking one of the column's own choices saves that one column of that one row at once. A choice column that is not required can be cleared there too.
- It takes the yes/no tick's path from #1623: the list's answer says which rows each such column may be changed on, the save carries the version on screen, and a refused save goes back with a notice that names the row and the server's reason.
- Where the person may not change it, including a status a Workflow moves, the cell stays the plain value it is today.
- No setting on the column. Like the yes/no tick since #1623, every choice column gets it (owner, 22-Dec-2026).

## Capabilities

### Modified Capabilities

- `list-view`: a choice column is changed in the list, as a yes/no column is ticked there.

## Impact

- Web: the list's tick code (`ListTicks`) learns a choice value beside yes/no; the list's cell draws a button that opens the UI kit's choice menu where the person may change it, in the table, on phone cards and in List And Record's cards.
- Server: none. The list's `writable` answer already covers any column, and already leaves out a Workflow's state column.
