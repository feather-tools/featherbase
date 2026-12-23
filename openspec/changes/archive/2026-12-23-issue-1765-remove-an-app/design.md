## Decisions

### The preview is the removal, taken back

The preview runs the real removal in one transaction and rolls it back, so what it says and what happens can't differ. An upgrade's preview already works this way.

Rejected: counting with separate queries. Two lists of what goes would drift apart, and the one that is wrong deletes data nobody was shown.

### What the preview is confirmed against

The preview's id covers the content of every row that would go, not only how many there are. One row edited, or one replaced by another, asks for a new preview.

Rejected: comparing counts. A row added after another was deleted would go unseen.

### A Table is kept unless the app is known to have created it

An installation now records the Tables it took over. For apps installed before, a plainly named Table counts as created by the app only when it was made in the same moment as the installation. Any other plainly named Table stays.

Rejected: guessing from the activity log. Its lines are cut at 140 characters.

### A Table that stays keeps its columns

A taken-over Table keeps every column, also the ones the app added, because they hold its rows' data. A link from it to a removed Table becomes plain text with the same values.

Rejected: refusing while such a link exists. The Table can't be changed while its app is off, so the app could never be removed.

### Another app's link stops the removal

This holds for an optional link too. Turning it back into text would change another app's Table without its owner asking.
