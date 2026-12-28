## ADDED Requirements

### Requirement: Find rows by their tags

A Table's list SHALL show each row's tags beside its name, and SHALL narrow to the rows carrying a tag the person picks,
from the list's Tags button or from a row. With several picked it SHALL keep only the rows carrying every one of them.
Any spelling of a tag SHALL find it. It SHALL be the same in the Admin and on an app's page that places the list.

#### Scenario: Two tags keep the rows that carry both

```gherkin
Given a Task tagged "Urgent" and "Customer visit", one tagged "Urgent" and one tagged "Customer visit"
When the user lists the Tasks tagged "urgent" and "customer-visit"
Then only the Task carrying both is listed
```

#### Scenario: Meena finds her visits by their tags

Proven in a real browser, on the app's own page, by the tour `apps/web/tours/tags.tour.ts`.

- **WHEN** Meena picks "urgent" and then "customer visit" from the list's Tags button
- **THEN** the visits that are both are left, each showing its tags, and taking one tag off brings the others back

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

### Requirement: A list offers only the tags of the rows it holds

The Tags button SHALL offer the tags carried by the rows the list now holds, each with how many of them carry it. The rows
and the numbers SHALL cover only rows the person may read. Where a Table uses more tags than are sent at once, a word typed
SHALL be looked for among all of them, there and while tagging a row.

#### Scenario: A list tells nothing of a tag on a row the person may not read

```gherkin
Given a user who may read only the Tasks they made
And their own Task and someone else's, both tagged "Follow up", and someone else's also tagged "Resignation"
When the user lists the Tasks tagged "Follow up"
Then only their own Task is listed, and the tags offered are "Follow up", on one Task
And the Tasks tagged "Resignation" are none, the same as for a tag that no Task carries
```

### Requirement: A list has a Tags button only where there is a tag to see

A list SHALL have a Tags button only where rows the person may read carry a tag, or while it is narrowed by one, and SHALL
get it without a reload when the first tag is put on. A Table that takes no tags, or whose rows live in an outside
database, SHALL have none.

#### Scenario: A list has a Tags button only where the person may see a tag

```gherkin
Given a user who may read only the Tasks they made
And their own Task, and someone else's tagged "Resignation"
When the user opens the list of Tasks
Then it is told there are no tags
When the user tags their own Task "Follow up"
Then the list is told there are tags
```
