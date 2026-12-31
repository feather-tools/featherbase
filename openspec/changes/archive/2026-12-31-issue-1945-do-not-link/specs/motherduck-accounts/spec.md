## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: A login can be nobody's

**Reason**: It had no words for somebody who resigned, or for a vendor (#1945).

**Migration**: "A login that will never be linked says why" takes its place; a login marked External Consultant is a Consultant's.

## ADDED Requirements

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
