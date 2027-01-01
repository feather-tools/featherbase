# merging-people Specification

## Purpose
When one individual has ended up with two Person records, a manager folds one into the other: every way of
signing in, role, grant and record moves to the record that is kept, the other is closed and leads to it, and the
merge can be undone.

## Requirements

### Requirement: Two records of one individual are compared before they are merged

A manager who may merge people SHALL be able to fold one person's record into another that they pick. Before anything changes they SHALL see the two side by side, with what the merge would move and anything they should know first. Featherbase SHALL suggest keeping the record that has an employee record; the manager decides.

#### Scenario: Both records side by side, with the one to keep suggested

```gherkin
Given Ravi Kumar R, who has the email "ravi@lakeside.example", the employee code TN-1001 and the role Store Keeper
And Ravi Kumar, who signs in with the HR login "ravi_k" and has no employee code
When a System Manager asks to merge Ravi Kumar into another record and picks Ravi Kumar R
Then they see both records side by side, with the email, the HR login, the employee code and the role each one has
And keeping Ravi Kumar R is suggested, because that record has the employee record
When they confirm
Then Ravi Kumar's page says it was merged into Ravi Kumar R, and the name opens that record
```

### Requirement: Every way of signing in opens the kept record

After a merge, each way the closed record could sign in SHALL open the kept record, and no new person SHALL be made. The kept record's own password, email and username stay as they were; where it had none, it takes the closed record's. Where both have an address or a username of their own and they differ, the closed record's is not carried over, and the comparison SHALL say so. Invitations that are waiting SHALL outlast the merge and its Undo.

#### Scenario: Each way of signing in opens the kept record

```gherkin
Given Ravi Kumar R, who signs in with Google
And Ravi Kumar, who signs in with the HR login, with Microsoft and with a password
When a System Manager merges Ravi Kumar into Ravi Kumar R
Then signing in with Google, with the HR login, with Microsoft and with that password each opens Ravi Kumar R
And there are no more people than before
```

#### Scenario: Both had a password

```gherkin
Given Ravi Kumar R and Ravi Kumar each have a password of their own
When a System Manager merges Ravi Kumar into Ravi Kumar R
Then Ravi Kumar R's password still opens Ravi Kumar R
And Ravi Kumar's password opens nothing
```

### Requirement: Roles, access and records move to the kept record once each

Roles, the rows a person may see, shares, linked accounts and every record that names the closed person SHALL move to the kept record. What the kept record already has SHALL not be added a second time.

#### Scenario: Roles and records arrive once each

```gherkin
Given Ravi Kumar R holds the role Store Keeper, and Ravi Kumar holds Store Keeper and Auditor
And a delivery whose driver is Ravi Kumar, and a record shared with each of them
And a business role held by Ravi Kumar, named by his id in plain text
When a System Manager merges Ravi Kumar into Ravi Kumar R
Then Ravi Kumar R holds Store Keeper once and Auditor
And the delivery's driver is Ravi Kumar R, and the record is shared with Ravi Kumar R once
And the business role is held by Ravi Kumar R
```

### Requirement: The closed record stays, switched off, and leads to the kept one

The closed record SHALL be kept, switched off, and say which record it was merged into. Its open sessions SHALL end. What it created or changed in the past SHALL still say so, and both records' Activity SHALL say who merged them and when.

#### Scenario: The closed record is off and names the kept one

```gherkin
Given Ravi Kumar is signed in, and has created a delivery
When a System Manager merges Ravi Kumar into Ravi Kumar R
Then Ravi Kumar's record is switched off, names Ravi Kumar R as the record it was merged into, and can no longer be changed
And Ravi Kumar's open session has ended
And the delivery still says Ravi Kumar created it
And both records' Activity say who merged them
```

### Requirement: A merge that cannot be right is refused

A record SHALL NOT be merged into itself, into or from a built-in account, into a record that is switched off or was itself merged away, or by a manager who is one of the two. A record already merged away SHALL NOT be merged again. Each refusal SHALL say why.

#### Scenario: Merges that are refused

```gherkin
Given Ravi Kumar R and Ravi Kumar, a record that is switched off, and a record that was merged away
When a System Manager tries to merge Ravi Kumar into itself, into the built-in Administrator, into the record that is switched off, and into the record that was merged away
Then each is refused, saying why
And the record that was merged away cannot be merged again
And a System Manager cannot merge Ravi Kumar into their own record
```

### Requirement: Merging needs a right of its own

Merging people SHALL need a right that is granted to a role, separate from the right to change people. Someone who is not a System Manager SHALL NOT merge a System Manager's record away, nor merge another record into one. They SHALL merge, or undo a merge of, only records that hold no role they do not hold themselves. The right SHALL be granted for all people or not at all, and SHALL NOT be used from a test-mode or preview sign-in, nor by a service account.

#### Scenario: Only someone given the right may merge

```gherkin
Given Meena Das holds a role that may merge people, and Bala Nair may change people but not merge them
When Bala Nair tries to merge Ravi Kumar into Ravi Kumar R
Then it is refused
When Meena Das merges Ravi Kumar into Ravi Kumar R
Then it is done
And Meena Das can merge neither a System Manager's record into another, nor another record into a System Manager's
```

### Requirement: A merge can be undone

Undoing a merge SHALL switch the closed record back to what it was and give each record back what the merge moved, as far as it has not changed since. What could not be put back SHALL be counted in the answer. Undo SHALL be refused while a later merge builds on this one, naming it. Undo SHALL be refused while the kept record is switched off, if it would switch the closed record on.

#### Scenario: A merge undone

```gherkin
Given Ravi Kumar was merged into Ravi Kumar R, which moved a role, the HR login, a password and a delivery
When the System Manager undoes the merge
Then Ravi Kumar's record is on again with its role, its HR login, its password, its username and its delivery
And Ravi Kumar R has only what it had before
And both records' Activity say the merge was undone
```

#### Scenario: What changed since is left and counted

```gherkin
Given Ravi Kumar was merged into Ravi Kumar R, and the delivery that moved was then given to another driver
When the System Manager undoes the merge
Then the delivery stays with that driver
And the answer says one record was not put back
```

#### Scenario: Undo waits for a later merge

```gherkin
Given Ravi Kumar was merged into Ravi Kumar R, and Ravi Kumar R was then merged into Ravi K
Then Ravi Kumar's record leads straight to Ravi K
When the System Manager tries to undo the first merge
Then it is refused, naming the later merge
```

### Requirement: An assistant can merge for a manager

An assistant connected for someone who may merge people SHALL be able to preview a merge, do it and undo it, under the same rules as on the screen.

#### Scenario: An assistant merges two records

```gherkin
Given an assistant connected for a System Manager
When it asks what can be done with a person's record
Then previewing a merge, merging and undoing a merge are among the answers
When it merges Ravi Kumar into Ravi Kumar R
Then Ravi Kumar's record leads to Ravi Kumar R
```
