## ADDED Requirements

### Requirement: Rename a tag once, and say when to use it

A tag SHALL be a record of its own, for the rows of one Table, with the word and a note that says when to use it. Changing
its word SHALL change it on every row that has it, and on no other Table's. Only an administrator, or someone given the
right to change tags, SHALL be able to change one or open the list of them. A word that Table has as a tag already SHALL be
refused, and so SHALL deleting a tag that is on a row. A retired tag SHALL stay on its rows and
be offered no more. A page open on a row SHALL show the new word by itself, and a tag picked from a list read before the
rename SHALL be the renamed one.

#### Scenario: A tag is renamed once

```gherkin
Given two Tasks and a Visit tagged "urgent"
When an administrator renames the Tasks' tag to "very urgent"
Then both Tasks show "very urgent"
And the Visit still shows "urgent"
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
read, and leave out retired ones. A tag that says when to use it SHALL say so there. It SHALL be asked for only when they start to tag, never as the page opens.

#### Scenario: A person is offered only the tags of rows they may read

```gherkin
Given a user who may read only the Tasks they made
And their own Task tagged "Email" and someone else's tagged "Resignation"
When the user asks which tags the Tasks use
Then they are given "Email", on one Task, and nothing of "Resignation"
```
