## Decisions

### Each Table has its own tags

*Rejected: one tag for the whole platform.* A rename by the people who look after visits would change what a site or a ticket says, which they may not even be able to open. What it gives up is changing a word everywhere at once. Going to one later means choosing between two notes for the same word; that is the cost of being wrong.

### A tag has one spelling, also for someone who can't open the others

Until now, a word only on records a person may not read kept their own spelling. A tag that is renamed once can't have two. They are still never offered it, and learn its spelling and note only by typing the exact word.

### Administrators change tags, and the right is an ordinary one

The list of tags holds words from records its reader may not open. So it isn't opened to whoever may tag, or may change the Table's rows. A right on `Tag` covers the tags of every Table.

### A tag picked from the list is sent by its id

The list is kept for a minute (#1656), so it may show a word the tag no longer has. Sending the word would make the old tag again, beside the renamed one. What is typed is still sent as a word.

### A tag remembers its former words, on its own row

People go on typing the word they know, and an app goes on sending it. So the keys of a tag's former words are kept in `tag.former_keys`, and one condition (`hasWord`) asks for both. A word given to a tag on purpose, by a rename or on the Tags page, is taken from the one that only had it before; renamed back, a tag keeps the word it had in between. Within one Table a word therefore means at most one tag.

Someone who may open none of its rows is never offered the tag, nor shown its former words. By typing one exactly they join the tag and read its present word, as they do by typing the present one.

*Rejected: a table of words.* It would need to follow renamed and removed Tables; on the row, the words go where the tag goes.
