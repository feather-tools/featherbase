# Assignments, Tags and Rules

## Purpose

A row can be handed to a person to work on, labelled freely with tags to
group and find later, and — for the rows that match a rule — handed out on
its own, spreading the work evenly across a pool of people. An administrator
can also attach a short script to a Table to check or fill in its rows as
they are saved.

## Requirements

### Requirement: Assign a row to someone

Anyone who can read a row and whose role lets them assign work SHALL be
able to assign it to a person; a person who doesn't exist SHALL be refused. Assigning
it SHALL add it to that person's own list of what's assigned to them and
notify them (see Notifications, Email and Webhooks), and a row SHALL be
assignable to more than one person at once.

#### Scenario: Assign a row

- **WHEN** the user assigns a row to Priya
- **THEN** it appears on Priya's own list of assignments

#### Scenario: Assign to two people

- **WHEN** the user assigns the same row to Alex and then to Priya
- **THEN** it appears on both of their lists

#### Scenario: A row the user can't read

- **WHEN** a user who cannot read a row tries to assign it
- **THEN** it is refused and no one is assigned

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

### Requirement: Take no new tags where they are switched off

Where an administrator has switched tags off for a Table, the server SHALL refuse a new tag on its rows, whoever asks and
from wherever. The tags its rows already have SHALL still be shown.

#### Scenario: Tags are switched off for a Table

```gherkin
Given a Task tagged "Follow up"
And an administrator has switched tags off for Tasks
When the user tags the Task "Urgent"
Then it is refused, saying the Table takes no tags
And the Task still shows only "Follow up"
```

### Requirement: Auto-assign new rows with a rule

The user SHALL be able to set up a rule that, whenever a new row of a
chosen kind matches an optional condition, assigns it to the next person in
a chosen pool, cycling through the pool in turn. Turning the rule off SHALL
stop it assigning anyone.

#### Scenario: A rule spreads new rows across a pool

- **WHEN** two new support tickets are created in a row and a rule pools
  Alex and Priya for tickets
- **THEN** the first ticket is assigned to Alex and the second to Priya

#### Scenario: A rule records who got the row

- **WHEN** a rule is set to record the assignee in a ticket's agent field and
  a new ticket matches it
- **THEN** the ticket's agent field shows the person it was assigned to

#### Scenario: A row that doesn't match

- **WHEN** a new ticket doesn't meet the rule's condition
- **THEN** no one is assigned to it

#### Scenario: A disabled rule assigns no one

- **WHEN** a matching row is created while its assignment rule is turned
  off
- **THEN** no one is assigned to it

#### Scenario: An edited row doesn't trigger the rule

- **WHEN** an existing row is edited so that it now matches a rule's
  condition
- **THEN** the rule does not assign it — only newly created rows are
  considered

### Requirement: Check or fill in a row with a script

An administrator SHALL be able to attach a short script to a Table that runs
whenever one of its rows is saved. It can refuse the save with its own
message or fill in fields, and a script that is switched off does nothing.

#### Scenario: Refuse a bad amount

- **WHEN** a script refuses negative amounts and the user saves a row with an
  amount of minus one
- **THEN** the save is refused with the script's message
- **AND** a row with a positive amount saves normally

#### Scenario: Fill in a field

- **WHEN** a script labels rows over 100 as "big" and the user saves a row
  with an amount of 200
- **THEN** the saved row is labelled "big"

#### Scenario: A script switched off

- **WHEN** a script that would refuse every save is switched off
- **THEN** saves go through

### Requirement: A script cannot reach beyond its row

A script SHALL work only on the row or details it is given. It SHALL NOT
reach the server's files, network or settings, and a script that runs too
long SHALL be stopped and its save refused.

#### Scenario: A script that reaches for the server

- **WHEN** a script tries to read a file or call another site
- **THEN** the save is refused with an error

#### Scenario: A script that never ends

- **WHEN** a script loops forever
- **THEN** it is stopped and the save is refused

### Requirement: A script can answer when called by name

An administrator SHALL be able to define a script that other parts of the
system call by name with some details and that sends back an answer. A name
with no enabled script SHALL be refused as not found.

#### Scenario: Call a script by name

- **WHEN** a script that doubles a number is called with 4
- **THEN** the answer is 8

#### Scenario: An unknown name

- **WHEN** something calls a script name nobody defined
- **THEN** it is told there is no such script

### Requirement: See who a row is assigned to

Everyone who can open a row SHALL see the names of the people it is assigned to, even if they may not look people up. Someone who can't open the row SHALL NOT learn who it is assigned to.

#### Scenario: A reader sees who the row is assigned to

```gherkin
Given a Task assigned to Priya
And a user who can open the Task but may not look people up or see to-do lists
When the user asks who the Task is assigned to
Then the answer is Priya's name and nothing else about Priya
```

#### Scenario: Someone who can't open the row learns nothing

```gherkin
Given a Task assigned to Priya
And a user who can't open the Task
When the user asks who the Task is assigned to
Then the user is refused
```

### Requirement: Assign a row on any app's page

An app's page SHALL be able to show who a row is assigned to and let the user assign it, with nothing for the app to declare. It is the same list as in Featherbase's own screens, and the same people may assign.

#### Scenario: A row assigned on an app's page is assigned in the Admin too

```gherkin
Given a Task of the app "other", whose Table offers assigning
When the user assigns the Task to Priya on the app's page
Then the Admin's form for the Task shows it is assigned to Priya
And Priya is told
When the user assigns the Task to Alex in the Admin
Then the app's page shows Priya and Alex
And Alex is told
```

#### Scenario: Someone who may not assign only sees the names

```gherkin
Given a Task of the app "other" assigned to Priya
And a user who can open the Task but whose role does not let them assign
When the user opens the Task on the app's page
Then the user sees Priya's name and no way to assign the Task
```

### Requirement: Assign someone found by name

When assigning a row, the user SHALL choose the person by name or email address, whether or not they may read people's records. The row is then assigned to that person, and the list of who it's assigned to shows their name. A record merged into another, or someone switched off, is not found.

#### Scenario: Assign by name

```gherkin
Given a user who may assign Tasks but may not read people's records
When the user looks for "priya" in the assign box, chooses Priya and assigns
Then the Task is on Priya's own list of assignments
And the Task shows the user it is assigned to Priya by name
```

### Requirement: Offer the tags already in use

Someone tagging a row SHALL be offered the tags its whole Table already uses, the most used first, each with how many
rows carry it, so that one idea keeps one spelling. The offer and its numbers SHALL cover only rows that person may
read, and leave out retired ones. A tag with a note SHALL show it there. The offer SHALL be asked for only when they start
to tag, never as the page opens. Where a
Table uses more tags than are sent at once, a word typed SHALL be looked for among all of them.

#### Scenario: A person is offered only the tags of rows they may read

```gherkin
Given a user who may read only the Tasks they made
And their own Task tagged "Email" and someone else's tagged "Resignation"
When the user asks which tags the Tasks use
Then they are given "Email", on one Task, and nothing of "Resignation"
```

### Requirement: Find rows by their tags

A Table's list SHALL show each row's tags beside its name. Quick Filter SHALL have a list of them, Tags, which works as its
other lists do: each tag with how many of the rows carry it, and with several picked the rows that carry any of them.
Clicking a tag on a row SHALL make it the only tag picked and leave the other filters. Any spelling of a tag SHALL find it.
It SHALL be the same in the Admin and on an app's page that places the list.

#### Scenario: Two tags keep the rows that carry either

```gherkin
Given a Task tagged "Urgent", one tagged "Customer visit" and one tagged "Later"
When the user lists the Tasks tagged "urgent" or "customer-visit"
Then the first two are listed, and the third is not
```

#### Scenario: Meena finds her visits by their tags

Proven in a real browser, on the app's own page, by the tour `apps/web/tours/tags.tour.ts`.

- **WHEN** Meena opens Quick Filter and picks "very urgent", and later "waiting for parts" too
- **THEN** the visits carrying the first are left, and then those carrying either, each showing its tags

### Requirement: A list narrowed by a tag follows the tag when it is renamed

A saved view, a kept address and a remembered filter by a tag SHALL go on finding its rows after the tag is renamed, and
SHALL then say the word it has now, to whoever may see it on a row; to anyone else, the word they had. Open lists SHALL
show the new word without a reload. A retired tag SHALL still find the rows that carry it.

#### Scenario: A kept filter finds a renamed tag, and says its word only to who may see it

```gherkin
Given a user who may read only the Tasks they made
And someone else's Task tagged "urgent", since renamed to "closing the shop"
When both open the list of Tasks they had narrowed to "urgent"
Then the other person finds the Task, and is told the tag is now "closing the shop"
And the user finds nothing and is told nothing
```

### Requirement: Quick Filter lists only tags the person may see

The Tags list and its numbers SHALL cover only rows the person may read. It SHALL be there only where such a row carries a
tag, or while the list is narrowed by one, and SHALL come without a reload when the first tag is put on. A Table that takes
no tags, or whose rows live in an outside database, SHALL have none.

#### Scenario: A list tells nothing of a tag on a row the person may not read

```gherkin
Given a user who may read only the Tasks they made
And their own Task and someone else's, both tagged "Follow up", and someone else's also tagged "Resignation"
When the user lists the Tasks tagged "Follow up"
Then only their own Task is listed, and the tags in Quick Filter are "Follow up", on one Task
And the Tasks tagged "Resignation" are none, the same as for a tag that no Task carries
```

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

### Requirement: Put back a tag just taken off

Taking a tag off SHALL ask nothing, and SHALL then say beside the tags what was taken off, with a way to put it back, for
each tag taken off, until the person leaves the page or the tag is on the row again. Putting it back SHALL be adding it: whoever may tag
the row may do it, and a refusal SHALL say why. It SHALL be the same tag, whatever it is called by then.

#### Scenario: A tag taken off by mistake

- **WHEN** the user takes "urgent" off a row and presses Undo
- **THEN** the row shows "urgent" again

### Requirement: Tell who changed a row's tags

A row's history SHALL say who added and who removed which tag, and when, to everyone who can open the row and to no one
else, whether or not its Table tracks changes. It SHALL be the same on an app's page and in the Admin. Only a change that
happened SHALL be told, once. These entries SHALL NOT hold back the row's deletion; they and the row's tags SHALL go with it.
A row opened through a view SHALL show its base row's history.

#### Scenario: Someone else sees who took a tag off

```gherkin
Given a Task that Priya tagged "urgent"
And a user who may only read Tasks
When Priya takes "urgent" off the Task
Then the Task's history tells the user that Priya added "urgent" and later removed it
```

### Requirement: The person a rule records is written as a save

When an assignment rule records the person it picked in the row, the Table's own checks SHALL run as on any save. A check that refuses SHALL leave that field empty, and the row SHALL still be assigned to the person. A change the checks make to the row SHALL NOT be stored by this step.

#### Scenario: A script refuses the person the rule picked

```gherkin
Given a rule that assigns new tickets to Priya and records her in the ticket's agent field
And a script on tickets that refuses a ticket whose agent is Priya
When a new ticket is created
Then the ticket's agent field is empty
And the ticket is assigned to Priya
```
