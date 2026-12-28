## ADDED Requirements

### Requirement: Rename a tag once, and say when to use it

A tag SHALL be a record for the rows of one Table, with a note that says when to use it. Changing its word SHALL change it
on every row that has it, pages open on them included, and on no other Table's. Only an administrator, or someone given
the right, SHALL change one or open the list of tags. A word the Table already has SHALL be refused, and so SHALL deleting
a tag in use. A retired tag SHALL stay on its rows and be offered no more.

#### Scenario: A tag is renamed once

```gherkin
Given two Tasks and a Visit tagged "urgent"
When an administrator renames the Tasks' tag to "very urgent"
Then both Tasks show "very urgent"
And the Visit still shows "urgent"
```

### Requirement: Know a renamed tag by the words it had

A word a tag had before SHALL still mean that tag, typed by a person or sent by an app, to put it on a row or to take it
off, until the word is given to a tag on purpose: then it means that one. Someone offered the tag SHALL find it by those
words too; no one else SHALL be shown them. A deleted row SHALL leave no tags for a new row with its id.

#### Scenario: The old word is the renamed tag

```gherkin
Given a Task tagged "urgent", and the tag renamed to "very urgent"
When the user tags another Task "Urgent"
Then that Task shows the tag "very urgent"
And the Tasks use one tag, "very urgent", on two Tasks
```

## MODIFIED Requirements

### Requirement: Tag a row freely

Anyone who can read a row SHALL be able to add or remove its tags, and
tags SHALL be visible to anyone else who can read that row.

Two spellings that differ only in capitals, spaces, hyphens or underscores SHALL be one tag, whoever adds it and from
wherever. A tag SHALL be shown as it was first typed, until it is renamed, and in that spelling to everyone. A row SHALL
carry a tag once, and any spelling SHALL take it off.

#### Scenario: Another spelling is the same tag

```gherkin
Given a Task tagged "Follow up"
When the user tags another Task "follow-up"
Then that Task shows the tag "Follow up"
And the Tasks use one tag, "Follow up", on two Tasks
```

#### Scenario: Add and remove a tag

- **WHEN** the user tags a row "urgent" and later removes that tag
- **THEN** the tag shows on the row until removed, and is gone afterward

#### Scenario: Another reader sees and removes it

- **WHEN** one person tags a row and another person who can read it opens it
- **THEN** the second person sees the tag and can remove it

#### Scenario: A row the user can't read

- **WHEN** a user who cannot read a row tries to see or add its tags
- **THEN** they are refused

### Requirement: Offer the tags already in use

Someone tagging a row SHALL be offered the tags its whole Table already uses, the most used first, each with how many
rows carry it, so that one idea keeps one spelling. The offer and its numbers SHALL cover only rows that person may
read, and leave out retired ones. A tag with a note SHALL show it there. The offer SHALL be asked for only when they start
to tag, never as the page opens.

#### Scenario: A person is offered only the tags of rows they may read

```gherkin
Given a user who may read only the Tasks they made
And their own Task tagged "Email" and someone else's tagged "Resignation"
When the user asks which tags the Tasks use
Then they are given "Email", on one Task, and nothing of "Resignation"
```
