## Decisions

### A tag added or removed is an entry in the record's own history

It goes into `version`, as sharing does, whether or not the Table tracks changes, so every screen that shows a record's history shows it.

*Rejected: keep the tag's row and mark it removed.* It holds only the last time, and every read of tags would have to skip the removed ones. *Rejected: a table of tag changes.* It needs a screen of its own to be seen beside the record's other changes.

*Given up:* "every tag Meena removed this month" is a slow question.

### Tag changes don't hold a delete back

Whoever may read a record may tag it, so otherwise a reader could stop its deletion. They go with the record.

### The Undo is beside the tags and stays until the page is left

The mistake is seen where it was made, and there is no hurry. *Rejected: a message at the bottom for some seconds,* which is easily missed; an app's page also has no place for one.
