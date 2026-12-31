# Notifications, Email and Webhooks

## ADDED Requirements

### Requirement: See your notices from any page

Everyone signed in SHALL be able to look at their newest notices, and open all of them, from any page of any app. Each notice is listed on its own, newest first, and the number on the bell is the number of unread ones. Looking marks nothing as read.

#### Scenario: Ravi looks at his notices

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and Dev shared the order "Shelves" with him
When Ravi opens his notices
Then he reads that Dev shared "Shelves" with him, and before it that Asha asked him a question on "Racks"
And the bell still says 2
```

### Requirement: A notice names its record as the reader may see it

A notice about a record SHALL call it by its name today. Once the reader can no longer open the record, its name and the notice's second line SHALL be left out.

#### Scenario: The order is renamed

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When the order "Racks" is renamed "Tall Racks"
Then Ravi's notice is about "Tall Racks"
```

#### Scenario: Ravi can no longer open the order

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", then closed the question, saying "Found it on the bill"
When Ravi can no longer open the order
Then his notices say so, and say neither "Racks" nor "Found it on the bill"
```

### Requirement: A notice opens what it is about

A notice SHALL open the page its app named or, without one, the record, in the app the user is in. It SHALL be no link where the user can't open that page or record, or its app is off or removed.

#### Scenario: A notice names a page of its app

```gherkin
Given the app Shifts told Ravi "Nothing running since 9:00 am", naming its page "My Day"
When Ravi opens his notices
Then the notice links to "My Day"
And once Shifts is switched off, the notice is still there and links to nothing
```

### Requirement: Mark notices as read

A notice SHALL become read when the user opens it or marks it, or marks all of them, and marking all can be undone. Answering or closing a question SHALL mark the notices that asked it as read.

#### Scenario: Ravi marks all, then takes it back

```gherkin
Given Ravi has 3 unread notices and 1 he has read
When Ravi marks all as read, and then undoes it
Then the same 3 are unread again
```

#### Scenario: Ravi answers

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi answers it
Then his notice about the question is read
```

#### Scenario: Asha tries Ravi's notice

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Asha marks Ravi's notice as read
Then she is answered as for a notice that never existed
And Ravi's notice is still unread
```

### Requirement: An app tells a person

An app SHALL be able to tell a person something, from what a user does in it or from its scheduled work, in the bell and by email if it asks. A user's step in an app SHALL tell nobody unless it is saved, and once if it is repeated. The app SHALL learn whether the email could reach the person, so that it never says so falsely.

#### Scenario: Asha approves Ravi's swap

```gherkin
Given Asha uses the app Shifts, on a site with no mail server
When Asha approves Ravi's swap, and her browser sends that twice
Then Ravi has one notice from Asha, and Shifts learned that no email reached him
```

#### Scenario: The approval is not saved

```gherkin
Given Asha uses the app Shifts
When Asha approves Ravi's swap and Shifts refuses it at the last moment
Then Ravi has no notice and no email
```

### Requirement: Be told about access

Someone who asked for access to an app SHALL be told when they can open it, or that their request was declined. Everyone who can give that access SHALL be told of a new request.

#### Scenario: Ravi is given access

```gherkin
Given Ravi asked for access to the app Shifts
When an administrator gives him access
Then the administrator was told that Ravi asked
And Ravi is told that he can open Shifts, with a link to it
```

#### Scenario: Ravi is declined

```gherkin
Given Ravi asked for access to the app Shifts
When an administrator declines, saying "Not his work"
Then Ravi is told that his request was declined, and not why
```

## MODIFIED Requirements

### Requirement: Only you read your notices

A notice SHALL be there only for the person it is for. No role is an exception: to anyone else, the Administrator included, another person's notice SHALL answer as one that does not exist. The record of what an app's job did SHALL say whom it told, not what. A tester viewing as the person SHALL see their notices and change none.

#### Scenario: An administrator looks for Ravi's notices

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a System Manager and the Administrator list, count and open the notices
Then neither finds Ravi's notice
And opening it by its id answers as an id that was never there
And Ravi's own unread count is 1
```

#### Scenario: An assistant with an administrator's access

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a System Manager's assistant asks for the notices
Then it is given none of Ravi's
```

#### Scenario: A tester views as Ravi

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When a tester viewing as Ravi opens the notices and marks all as read
Then the tester reads Ravi's notice, and the marking is refused
And Ravi's notice is still unread
```
