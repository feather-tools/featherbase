## ADDED Requirements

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
