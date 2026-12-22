## Decisions

### Who a record is assigned to is a read of the record, not of the to-do list

`GET /api/assignments/<table>/<row>` opens the record as the person asking, then answers with the people who have an open to-do for it: id, name, and whether this person may open them. It returns nothing else of the to-do (no description, priority or author).

*Rejected: keep reading the ToDo Table and grant everyone read on it.* That would show every person everyone's to-dos, for records they can't open.

### An assignee's name is shown without the right to read people

The name comes from the same place as "who changed this record" (#1224): the display name only, never an address or code. The name links to the person only where the viewer may open them.

*Rejected: the person lookup, which names only people the viewer may read.* An ordinary person would then see "Unnamed person", which does not tell them who the record is assigned to.
