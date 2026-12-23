## Context

The person picker, the names lookup, sharing, assigning by address, mentions and an app's people calls all read the Person Table as the viewer. Without the right to read it they find nobody. #1771 holds the owner's decisions; the ones below follow from them.

## Decisions

### One lookup with a fixed answer, not a wider right to read

A people directory on the server answers from a fixed list: name, email, and job and store for equal names. It takes text or ids and nothing else: no column, filter or order. Rejected: giving everyone a right to read two columns of the Person Table. That right would reach the Person list, its filters, export, search and connected assistants, and each would need its own limit.

### The same answer for everyone, whatever else they may read

Someone who may read the whole Person Table gets the same picker as everyone else. Rejected: matching usernames and employee codes for those who may read them. It would be a second set of rules to keep safe, and a person viewed as someone else would find other people than that person does. Finding by code stays in the Admin's search and Find Person, for those who may read people.

### An automation still needs the right to read people

"Anyone signed in" is a person. A service account finds and names people only where it may read the Person Table, as today.

### One of two namesakes is mentioned by name and email

A mention is kept as the words written, and a name two people share tells nobody. The email is already on show, so the picked person is written as their name with their email. Rejected: the username, which is not on the fixed list; and the person's id, which is never shown to people.

### Who has which username stays closed

A comment can be written with a username typed by hand. The person it names is shown only to a reader who may open them, as today, so a comment is no way to find out who has a username.
