## MODIFIED Requirements

### Requirement: A System Manager links accounts to people from one screen

The Admin SHALL have a screen, for System Managers only, that lists the MotherDuck Accounts used by people and not yet reviewed, and shows one beside the list: its username, name, email, roles, the days it was first and last listed, and its ticket. With it SHALL be the people it may belong to, by email, by the same name and by a near one, each with their role, code, place, whether they are on the staff, and email; and anyone else can be looked for. Picking SHALL change nothing until it is saved, and what was saved can be changed or taken back. The screen SHALL also queue the sync on request, so the tickets of reviewed accounts close without waiting for the daily run.

#### Scenario: Linking a suggested person

- **WHEN** a System Manager opens the screen, picks one of an account's suggested people and saves it
- **THEN** the account is linked to that person, it leaves the accounts to review, and the next sync closes its ticket

#### Scenario: Someone who is not a System Manager

- **WHEN** someone who is not a System Manager asks for the screen's list, or to check or decide about an account
- **THEN** they are refused

## ADDED Requirements

### Requirement: The review says what speaks against a pick

Each person offered SHALL come with checks in plain words. That the login's email is at none of the group's domains SHALL speak against an employee. That only the name matches, how many others read like it, that there is no email to compare or another one, that they have left, and that an outside login has a role meant for staff SHALL be said as doubts. The same email, or the same name on a group domain where nobody else reads like it and no other email is known, SHALL need no check. A pick with a check against it SHALL be saved only with a reason.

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

### Requirement: A login can be nobody's

A System Manager SHALL be able to say that nobody in the company uses a login, and whether it is an External Consultant's, a Shared Login or a Service Account. The sync SHALL then close its ticket, raise no other and link it to nobody. Giving it a person later SHALL take that back.

#### Scenario: An outside consultant

```gherkin
Given the login "nilar", linked to the employee Nila R by mistake
When a System Manager picks nobody in the company, External Consultant, says why, that Bala Kumar asked, and gives a link to the ticket
Then "nilar" has no person, is an External Consultant's, and leaves the accounts to review
And the history of "nilar" says what changed, why, that Bala Kumar asked, and has the link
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
