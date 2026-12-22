## Decisions

### D1. One row per person per record

A star is a row naming the person, the Table and the record, with its place in that person's order. Rejected: a list in the person's settings, where stars on saved views live today. A settings list can't follow a record that is renamed, isn't cleaned when one is deleted, and loses a star when two tabs save at once. #1250 needs to count stars per saved view, which is a join on rows and a full scan of everyone's settings otherwise.

### D2. Permission is checked each time stars are read

The server lists a star only when an ordinary list read by that person, now, would return the record. A star on a closed record is kept, and shows again if access comes back. Rejected: deleting stars when access is lost. Access changes in many places (roles, places, data scopes, sharing), one would be missed, and a short mistake in someone's roles would destroy their list.

Starring a record that doesn't exist and one that is closed to the person are refused in the same words, so a star can't be used to find out what exists.

### D3. The server decides what is finished

A record is finished when any of these holds, looking only at columns the person may read:

- it is retired;
- its status is one of the words the platform already draws in grey (Done, Closed, Resolved, Cancelled and so on). The status is the column named `status` or `state`, or ending in `_status` or `_state`;
- a yes/no column named after one of those words, such as `done` or `is_done`, is ticked.

Any other record stays in the list until it is unstarred. Rejected: a setting on each Table, because the owner asked for nothing to declare per app. Rejected: deciding in the browser, because the Starred page spans Tables whose columns it has not loaded.

### D4. View As shows the person's stars, and changes nothing

A System Manager viewing as someone sees what that person sees, private saved views included, so stars follow the same rule. Starring is refused then, as every change is. Rejected: hiding them, which would make View As show a page the person doesn't have.
