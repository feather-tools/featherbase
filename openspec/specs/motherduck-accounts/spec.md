# MotherDuck Accounts

## Purpose

People read the MotherDuck data warehouse under their own MotherDuck usernames.
Featherbase keeps a record of every MotherDuck user, in step with MotherDuck's
own list, and says which person uses each one, so a username seen in the
warehouse can be looked up.

## Requirements

### Requirement: MotherDuck Accounts follow MotherDuck's own list

Featherbase SHALL keep one MotherDuck Account for every user MotherDuck lists,
brought in step every day. It only reads MotherDuck. An account SHALL be Active
while MotherDuck lists it and it can be used, Deprovisioned while MotherDuck
lists it but has switched it off, and Removed once MotherDuck no longer lists
it, with the day it went. An account is never deleted.

#### Scenario: A user switched off and a user gone

- **WHEN** MotherDuck switches one user off and stops listing another, and the
  daily sync runs
- **THEN** the first account reads Deprovisioned, the second reads Removed with
  that day, and both are still there

#### Scenario: MotherDuck will not list its users

- **WHEN** MotherDuck refuses to list its users to Featherbase
- **THEN** the sync changes nothing and says which permission to grant in
  MotherDuck

### Requirement: An account is linked to the person who uses it

When exactly one person has an account's email, the sync SHALL link the account
to that person. Every other account a person uses SHALL get one ticket asking
the MotherDuck reviewer to link it, naming the people whose names it reads as, each by
their line (`person-line`) as the reviewer may read it;
the ticket SHALL close itself once the account is linked, or marked as not to be linked. An account a program
uses gets no ticket, nor does one marked as not to be linked.

#### Scenario: Linked by email

- **WHEN** an account's email is the email of exactly one person
- **THEN** the account is linked to that person, and no ticket is raised

#### Scenario: Linked by hand

- **WHEN** an account has no email that names one person
- **THEN** one ticket asks the reviewer to link it, and once someone sets its
  person, the next sync closes the ticket

### Requirement: The review tickets sit under one umbrella ticket

Every review ticket the sync raises SHALL sit under one umbrella ticket. The sync
SHALL resolve the umbrella when none of its tickets is open, and reopen that same
umbrella, never a second, when it raises a new one (#1397).

#### Scenario: One umbrella across runs

- **WHEN** the sync raises tickets on two runs, and every ticket was closed between them
- **THEN** all of them sit under the same umbrella ticket, which was resolved after the first run's tickets closed and reopened by the second run

### Requirement: Search finds an account by its username or email

Searching for a MotherDuck username or its email SHALL find the account, shown
by its username.

#### Scenario: A login from the warehouse

- **WHEN** the user searches for a username seen in the warehouse's query history
- **THEN** the MotherDuck Account appears, and its person is one click away

### Requirement: A System Manager links accounts to people from one screen

The Admin SHALL have a screen, for System Managers only, that lists every MotherDuck Account by where it stands, with who it belongs to, or may belong to, and the one thing to know of it. An open account SHALL show what MotherDuck says of it, and the people its email or name leads to, told apart by role, code, place, standing and email. Anyone else can be looked for. Picking SHALL change nothing until it is saved. The screen SHALL also queue the sync on request, so that tickets close at once.

#### Scenario: Linking a suggested person

- **WHEN** a System Manager opens the screen, picks one of an account's suggested people and saves it
- **THEN** the account is linked to that person, it leaves the accounts to review, and the next sync closes its ticket

#### Scenario: Someone who is not a System Manager

- **WHEN** someone who is not a System Manager asks for the screen's list, or to check or decide about an account
- **THEN** they are refused

### Requirement: A review ticket opens the Link screen

Every review ticket SHALL link to the Link MotherDuck accounts screen at its account, and the umbrella to the screen. A sync SHALL add the link to an open review ticket raised without it, once (#1463).

#### Scenario: A ticket raised before the link

- **WHEN** an open review ticket has no link and the sync runs twice
- **THEN** the first run adds the link and the second changes nothing

### Requirement: Each change to an account is kept, to be explained

Featherbase SHALL keep a change for each account the sync finds added, switched off, removed or back, with the day it was found. The first list Featherbase ever reads SHALL make none. The MotherDuck reviewer SHALL be told once a run, however many accounts changed.

#### Scenario: One account goes and another comes

```gherkin
Given MotherDuck listed "asha_reports" and "ravi_md" yesterday, and the sync has read them
When MotherDuck no longer lists "ravi_md", lists "nila_new" as well, and the sync runs twice
Then "ravi_md" has the change Removed and "nila_new" the change Added, once each, with the day and no reason
And the reviewer has one notice, that 2 accounts changed
```

#### Scenario: An account is switched off and comes back

```gherkin
Given MotherDuck lists "ravi_md"
When MotherDuck switches it off, and later on again, and the sync runs after each
Then "ravi_md" has two changes, Switched Off and then Back
```

### Requirement: A System Manager says who asked for a change and why

Beside the accounts, a System Manager SHALL see the changes to them, those nobody has explained first, and give each a reason, who asked, a line of detail and, where their own team made the change, a ticket. A ticket SHALL be asked for and never required. The reason Other SHALL need a line of detail. What was said SHALL be kept with the account. What somebody had entered on a change without a reason SHALL be there to go on from.

#### Scenario: A shared login is removed

```gherkin
Given the account "store_shared" was found Removed, and nobody has said why
When a System Manager opens that change, chooses "Shared Login", says that Bala Kumar asked and that their team did it, and gives no ticket
Then it is saved, says that there is no ticket yet, and no change is left to explain
And the record of "store_shared" lists the change
```

### Requirement: The review says what speaks against a pick

Each person offered SHALL come with checks in plain words. An email outside the group's domains SHALL speak against an employee. A match by name only, others who read alike, another name in MotherDuck, no or a different email, having left, a standing not known, and a staff role on an outside login SHALL be said as doubts. The same email needs no check, nor does a name nobody else reads like on a group domain. A pick with a check against it SHALL be saved only with a reason.

#### Scenario: A consultant whose name reads like an employee's

```gherkin
Given the group's only email domain is "lakeside.example"
And Nila R, on the staff, with no email, and Nilavan K, also on the staff
And the login "nilar" of Nila Ramesh, at "nila@outside.example", with the staff role "lakeside_staff"
When a System Manager reviews "nilar" and picks Nila R
Then they read that the email is at outside.example, not one of the group's domains
And that only the name matches, and 1 other person reads like it
And that there is no email for Nila R to compare
And that the login has the staff role lakeside_staff
And it is not saved without a reason
```

#### Scenario: A login that is plainly someone's

```gherkin
Given the group's only email domain is "lakeside.example"
And Kavya Menon, whose name nobody else's reads like
When a System Manager reviews the login "kavya" of Kavya Menon, at "kavya@lakeside.example"
Then nothing speaks against Kavya Menon, and she is linked without a reason
```

### Requirement: Questions about a login are comments on its record

The review SHALL show the comments and history of the account's record, and take comments and questions there. An account with an unanswered question SHALL say so in the list, and SHALL not be held back.

#### Scenario: Asking a colleague

```gherkin
Given the login "nilar" is to be reviewed
When a System Manager asks Bala Kumar, who can open the account, whether "nilar" is a consultant
Then Bala Kumar is told, and "nilar" says that a question is open until it is answered
```

### Requirement: A site says which email domains are the group's

A System Manager SHALL be able to list the group's email domains, each with the legal company it belongs to and a description; a company can have several. A domain SHALL be kept in one form however it was typed. While none is listed, no email SHALL be called an outside one, and the review SHALL say so.

#### Scenario: Two domains of one company

```gherkin
Given no domain is listed
When a System Manager lists "@Lakeside.example" and "lakeside-stores.example", both of Lakeside Fashions Private Limited
Then an email at either is the group's, and "outside.example" is not
And "LAKESIDE.example" is refused as already listed
```

### Requirement: An account is written only when something about it changed

The sync SHALL write an account the day it is first found, and after that only when its username, email, name, roles or status in MotherDuck changed. An account that is as it was SHALL keep its Last Updated and its history, on whatever day the sync runs.

#### Scenario: A quiet day, and a day with one change

```gherkin
Given the sync read "asha_reports" and "ravi_md" on Monday
When it runs on Tuesday and MotherDuck lists both as they were
Then neither account was written, and neither has a new line in its history
But when MotherDuck gives "ravi_md" another role on Wednesday, only that account is written
```

### Requirement: A login that will never be linked says why

A System Manager SHALL be able to say that a login will not be linked, and why: Resigned, Consultant, Vendor, Shared Login or Service Account. A reason SHALL be needed, a note may be given, and no Person is needed. The login SHALL then not count as one to review, the sync SHALL close its ticket, raise no other and link it to nobody, and the list SHALL show its reason and its status in MotherDuck. Giving it a person later SHALL take the reason away, and it can be put back to review.

#### Scenario: An outside consultant

```gherkin
Given the login "nilar", linked to the employee Nila R by mistake
When a System Manager picks Don't Link, Consultant, says why, that Bala Kumar asked, and gives a link to the ticket
Then "nilar" has no person, is not linked because it is a Consultant's, and leaves the accounts to review
And the history of "nilar" says what changed, why, that Bala Kumar asked, and has the link
```

#### Scenario: No reason is given

```gherkin
Given the login "ravi_md" is to be reviewed
When a System Manager says that it will not be linked, and gives no reason
Then it is refused, and "ravi_md" is still to be reviewed
```

### Requirement: Resigned answers why the account went

Marking a login Resigned SHALL give the reason Left to each unexplained change since the account last came that says it was switched off or removed, with who asked and the ticket where given. Nothing somebody already entered on a change SHALL be replaced or emptied. A login already marked Resigned that is switched off or removed later SHALL get the reason Left by itself, and the reviewer SHALL not be asked.

#### Scenario: Somebody who resigned

```gherkin
Given the account "ravi_md" was switched off and then removed, and nobody has said why
When a System Manager marks "ravi_md" Resigned, and says that Bala Kumar asked, with a ticket
Then both changes have the reason Left, Bala Kumar and the ticket, and none is left to explain
```

#### Scenario: Marked before the account is switched off

```gherkin
Given "ravi_md" is marked Resigned while its account is Active
When MotherDuck switches it off, and the sync runs
Then that change has the reason Left, and the reviewer is not told of it
```

### Requirement: A resigned person's login is watched

While the account of a login marked Resigned is Active, the list SHALL warn that it still works. When the sync finds such an account back, it SHALL put the login back to review with a ticket, say so in its history and in the review, and link it to nobody, not even by email, until a System Manager decides. The other reasons SHALL stay.

#### Scenario: A resigned person's account comes back

```gherkin
Given "ravi_md", marked Resigned, with the email of Ravi Nair, and "nilar", marked Consultant, were both switched off
When MotherDuck switches both on again, and the sync runs twice
Then "ravi_md" is to be reviewed again, linked to nobody, with one new ticket, and the review and its history say why
And "nilar" is still not linked, as a Consultant's
```

### Requirement: A person's Activity says when an account was linked or unlinked

When a MotherDuck Account is given a person, that person's Activity SHALL say who linked which account, and when. When it is taken from someone, theirs SHALL say so; when it moves, each SHALL have their line. It SHALL be the same whether the linking screen, the account's own form or the daily sync did it, and the sync SHALL be named. No other change to an account SHALL say anything on a person.

#### Scenario: Linked, moved and unlinked

```gherkin
Given Kavya Menon and Ravi Nair, and the MotherDuck account "kavya_reports"
When a System Manager links "kavya_reports" to Kavya Menon on the linking screen
Then Kavya Menon's Activity says that they linked "kavya_reports"
When they give it to Ravi Nair on the account's own form
Then Kavya Menon's Activity says that they unlinked it, and Ravi Nair's that they linked it
When they take Ravi Nair off it
Then Ravi Nair's Activity says that they unlinked it, and Kavya Menon's has nothing new
```

#### Scenario: The daily sync links an account by its email

```gherkin
Given Kavya Menon, whose email is "kavya@lakeside.example"
When the daily sync finds the account "kavya_reports" with that email
Then Kavya Menon's Activity says that the sync linked "kavya_reports"
And when a later sync changes only the account's roles, her Activity has nothing new
```

### Requirement: An account in a person's Activity is told to whoever may open it

The line SHALL name the account as it is named now, as a link to it. Someone who may not open the account SHALL not be told of it: neither its name, nor its id, nor that there was one. This SHALL hold wherever recorded changes are read: listed, counted, or opened one at a time. The lines SHALL not hold back the deletion of the person.

#### Scenario: Someone who may open the person but not the account

```gherkin
Given Bala Kumar, who may open people but not MotherDuck Accounts
And the account "kavya_reports", linked to Kavya Menon
When Bala Kumar opens Kavya Menon's Activity
Then nothing he is sent holds the account's name, its id or the link
```

#### Scenario: The recorded changes tell no more than the person's Activity

```gherkin
Given Bala Kumar, who may read people and recorded changes, and of the MotherDuck accounts only "ravi_reports"
And "kavya_reports" and "ravi_reports", both linked to Kavya Menon
When Bala Kumar lists the recorded changes, counts them and opens each
Then he finds the one about "ravi_reports" alone, and every count says one
And opening the one about "kavya_reports" is refused
And a System Manager finds and opens both
```

#### Scenario: Deleting a person whose only history is an account linked and unlinked

```gherkin
Given Kavya Menon, to whom "kavya_reports" was linked and then unlinked, with nothing else in her history
When a System Manager deletes Kavya Menon
Then she is deleted, and the account and its own history are still there
```

#### Scenario: Reading it on the person's page

```gherkin
Given "kavya_reports" was linked to Kavya Menon and then unlinked
When a System Manager opens Kavya Menon's Activity
Then it says "linked MotherDuck account kavya_reports" and "unlinked MotherDuck account kavya_reports", each with who and when
And the account's name opens the account
```

### Requirement: Going through the logins to review

Once a login to review is decided, the next one to review SHALL open. What is picked or written on a login SHALL stay with it while the user looks at others, until it is saved or cancelled. An open login that is not linked SHALL say why, where that can be changed; while something else is picked on a decided one, it SHALL still say how it stands now.

#### Scenario: From one login to the next

```gherkin
Given the logins "priya" and "zed_nobody" are to be reviewed
When a System Manager writes a note on "priya", goes on to "zed_nobody" with the arrow keys and comes back
Then the note is still there
When they save "priya" as a Vendor's
Then "zed_nobody" opens
```

### Requirement: Several logins are decided at once

A System Manager SHALL be able to tick several logins and say once why none will be linked, except a program's, or link each to its best match. Linking SHALL be offered only where every one is to be reviewed, has not come back after Resigned, and has nothing speaking against its best match. It SHALL first ask, naming each login and person. Each login SHALL be held to the same rules as one decided alone. Those that are refused SHALL be named with why, and the others stay decided.

#### Scenario: Three logins are linked, and one was changed meanwhile

```gherkin
Given "asha", "bala" and "chitra" are to be reviewed, each with the email of one person
When a System Manager ticks the three, asks to link them, and somebody else marks "bala" a Vendor's before they answer
Then "asha" and "chitra" are linked, and "bala" is named as not linked and is still a Vendor's
When they undo it
Then "asha" and "chitra" are to be reviewed again, and "bala" is still a Vendor's
```

#### Scenario: One of the ticked logins has a doubt

```gherkin
Given "asha" has the email of one person, and "priya" only a name like somebody's
When a System Manager ticks both
Then they cannot link them together, but can say why neither will be linked
```

### Requirement: A decision can be undone

What was just decided SHALL be there to undo, for one login or several. Undo SHALL put back the person or the reason the login had, and that it came back after Resigned, and SHALL be told in its history. What marking it Resigned had said of its changes SHALL be taken back with it. A login that somebody changed since SHALL be left as it is, and the user told.

#### Scenario: A slip

```gherkin
Given the login "nilar", linked to Nila R with a reason
When a System Manager marks "nilar" a Consultant's, and undoes it
Then "nilar" is linked to Nila R again, and its history tells of both
```

#### Scenario: Somebody else changed it since

```gherkin
Given a System Manager marked the login "nilar" a Consultant's
When somebody else links "nilar" to Nila R, and the first one undoes what they did
Then it is refused, and "nilar" is still linked to Nila R
```
