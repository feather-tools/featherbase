# record-sharing Specification

## Purpose
Sharing gives one person one record that their role doesn't reach. It is for the exception: a colleague's opinion on an agreement, or help with a private ticket. Anyone who can open a record can share it, for as long as it is needed.

## Requirements

### Requirement: Share a record with a person

A user who can open a record SHALL be able to share it with a person, who then opens that record and no other. The person is notified, and sees who shared it.

#### Scenario: Ask a colleague about an agreement

```gherkin
Given the agreements "Northline" and "Southgate", which Suresh cannot open
When the user shares "Northline" with Suresh to view
Then Suresh opens "Northline" and sees that the user shared it
And Suresh is notified
And Suresh cannot open "Southgate"
```

### Requirement: Choose whether the person may edit

A user SHALL be able to let the person view the record or also edit it. A user who can only view the record shares it only for viewing. So does a user of a record whose readers its app names, since the app's own actions change it.

#### Scenario: Shared to edit

```gherkin
Given the user may edit the agreement "Northline", which Suresh cannot open
When the user shares it with Suresh to edit
Then Suresh changes its notes
```

#### Scenario: Shared by someone who only views it

```gherkin
Given the user can view the agreement "Northline" but not change it
When the user tries to share it with Suresh to edit
Then the user is told they can share it only for viewing
And Suresh cannot open it
```

### Requirement: Nobody shares more than they see

A user SHALL NOT be able to share a record while part of it is hidden from them, since the person would see all of it.

#### Scenario: Part of the agreement is hidden

```gherkin
Given the agreement "Northline", whose rate is hidden from the user
When the user tries to share it with Suresh to view
Then the user is told that part of it is hidden from them
And Suresh cannot open it
```

### Requirement: A share stops with the person it was given to

A person a record was shared with SHALL NOT be able to share it with anyone else.

#### Scenario: Suresh cannot pass it on

```gherkin
Given the user shared the agreement "Northline" with Suresh to edit
When Suresh tries to share it with Divya to view
Then Suresh is refused
And Divya cannot open it
```

### Requirement: See who a record is shared with

A user who can share a record SHALL see each person it is shared with, what they may do, who shared it and when it ends. The record's history says who shared it with whom. Someone who has the record only through a share is not told who else has it.

#### Scenario: One share on the agreement

```gherkin
Given the user shared the agreement "Northline" with Suresh to view
When a colleague who can open "Northline" looks at who it is shared with
Then they see Suresh, viewing only, shared by the user
And the history of "Northline" says the user shared it with Suresh
```

### Requirement: Take a share back

A user SHALL be able to take back a share they gave, and a user who may edit the record can take back or change any of its shares. The record then closes to that person at once, with its comments, files and history.

#### Scenario: Suresh no longer opens the agreement

```gherkin
Given the user shared the agreement "Northline", which has a comment and a file, with Suresh to view
And Suresh has opened it, its comment and its file
When the user takes the share back
Then Suresh cannot open "Northline", its comment, its file or its history
```

#### Scenario: Someone who only views it takes back only their own

```gherkin
Given the user can view the agreement "Northline" but not change it
And the user shared it with Suresh, and a colleague shared it with Divya
When the user takes back both shares
Then Suresh cannot open "Northline"
And Divya still can
```

### Requirement: A share can end by itself

A user SHALL be able to give a share a last day. After that day it closes as if it had been taken back.

#### Scenario: The day after the last day

```gherkin
Given the user shared the agreement "Northline" with Suresh to view until 31-Dec-2026
When it is 31-Dec-2026
Then Suresh opens "Northline"
When it is 01-Jan-2027
Then Suresh cannot open "Northline", its comment, its file or its history
```

### Requirement: Share from an app's page or the Admin

A record SHALL be shared the same way on an app's own page and in the Admin, and each shows shares made in the other.

#### Scenario: A task shared on its app's page

```gherkin
Given a task of the app "other", which Suresh cannot open
When the user shares it with Suresh on the app's page
Then the Admin's page of the task shows it is shared with Suresh
When the user takes it back in the Admin
Then the app's page shows it is shared with nobody
```
