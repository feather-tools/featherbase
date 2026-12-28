## ADDED Requirements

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
