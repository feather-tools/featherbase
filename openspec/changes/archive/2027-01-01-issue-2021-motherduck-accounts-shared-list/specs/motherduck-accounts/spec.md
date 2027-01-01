# MotherDuck Accounts

## MODIFIED Requirements

### Requirement: A System Manager links accounts to people from one screen

The Admin SHALL have a screen, for System Managers only, that lists every MotherDuck Account by where it stands, with who it belongs to, or may belong to, and the one thing to know of it. An open account SHALL show what MotherDuck says of it, and the people its email or name leads to, told apart by role, code, place, standing and email. Anyone else can be looked for. Picking SHALL change nothing until it is saved. The screen SHALL also queue the sync on request, so that tickets close at once.

#### Scenario: Linking a suggested person

- **WHEN** a System Manager opens the screen, picks one of an account's suggested people and saves it
- **THEN** the account is linked to that person, it leaves the accounts to review, and the next sync closes its ticket

#### Scenario: Someone who is not a System Manager

- **WHEN** someone who is not a System Manager asks for the screen's list, or to check or decide about an account
- **THEN** they are refused

### Requirement: A System Manager says who asked for a change and why

Beside the accounts, a System Manager SHALL see the changes to them, those nobody has explained first, and give each a reason, who asked, a line of detail and, where their own team made the change, a ticket. A ticket SHALL be asked for and never required. The reason Other SHALL need a line of detail. What was said SHALL be kept with the account. What somebody had entered on a change without a reason SHALL be there to go on from.

#### Scenario: A shared login is removed

```gherkin
Given the account "store_shared" was found Removed, and nobody has said why
When a System Manager opens that change, chooses "Shared Login", says that Bala Kumar asked and that their team did it, and gives no ticket
Then it is saved, says that there is no ticket yet, and no change is left to explain
And the record of "store_shared" lists the change
```

## ADDED Requirements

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
