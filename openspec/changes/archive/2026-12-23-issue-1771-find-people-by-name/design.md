## Context

The person picker, the names lookup, sharing, assigning by address, mentions and an app's people calls all read the Person Table as the viewer. Without the right to read it they find nobody. #1771 holds the owner's decisions; the ones below follow from them.

## Decisions

### One lookup with a fixed answer, not a wider right to read

A people directory on the server answers from a fixed list: name, email, and job and store for equal names. It takes text or ids and nothing else: no column, filter or order. Rejected: giving everyone a right to read two columns of the Person Table. That right would reach the Person list, its filters, export, search and connected assistants, and each would need its own limit.

### One list, with more ways to find for whoever may read more

Everyone gets the same answer by name and email. Someone who may read a person's record also finds that person by employee code or username, by the same rights as the Person Table, in the same list and order. The line then shows what matched, so the result makes sense. Rejected: name and email only, for everyone. Staff who know each other by code would lose a way to find people that they have today.

### An automation still needs the right to read people

"Anyone signed in" is a person. A service account finds and names only the people whose name and email it may read in the Person Table, as today: one kept to certain people keeps to them.

### One of two namesakes is mentioned by name and email

A mention is kept as the words written, and a name two people share tells nobody. The email is already on show, so the picked person is written as their name with their email. Rejected: the username, which is not on the fixed list; and the person's id, which is never shown to people.

### Who has which username stays closed

Anyone can put a person on a record, so someone without a name whom a record names (assigned, shared with, asked, in a column) reads as "Unnamed person", and as their username only to a reader who may read it. Whoever did something is still named to those who see it done, by their username where they have no name, as before. A comment can be written with a username typed by hand. The person it names is shown only to a reader who may open them, as today, so a comment is no way to find out who has a username.
