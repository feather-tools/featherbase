# person-line Specification

## Purpose
People are told apart by who they are, not only by name. One line says it, the same wherever a person is shown: their name, their code, and their role at a place; or, for someone from outside, what they are to the organisation. Everyone signed in reads it.

## Requirements

### Requirement: A person reads the same wherever they are described

Wherever a person is shown with who they are, the line SHALL read their name, then code · role at place, to everyone signed in, whatever else they may read. An automation is told only what its own roles read. It SHALL be the same for a person being chosen, one already chosen on a record, one named under a record's title and one linked to something. A name inside a sentence or a list column stays a name.

#### Scenario: The same line while choosing, once linked and in search

```gherkin
Given Arun Prakash, code KL-RR-0001 on the staff list, who is Staff at Lakeside
And two MotherDuck accounts, "arun" not linked to anyone and "arun_p" linked to him
When a System Manager looks for "arun" to choose a person
Then he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"
When they open Link MotherDuck Accounts
Then "arun" suggests "Arun Prakash · KL-RR-0001 · Staff at Lakeside"
And "arun_p" is linked to "Arun Prakash · KL-RR-0001 · Staff at Lakeside"
When they search for "arun"
Then he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"
```

#### Scenario: A person already chosen on a record

```gherkin
Given a Task whose lead is Arun Prakash, code KL-RR-0001, who is Staff at Lakeside
When a System Manager opens the Task
Then its lead reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"
When someone who may not read people's records opens the Task
Then its lead reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"
And his own record stays closed to them
```

#### Scenario: The line under a record's title

```gherkin
Given a Task whose lead is Arun Prakash, code KL-RR-0001, who is Staff at Lakeside
When a System Manager opens the Task
Then the line under its title reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside", a link to his record
When someone who may not read people's records opens the Task
Then the line under its title reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside", and is no link
When they open the Task in the panel beside its list
Then the panel reads the same, and is no link
```

### Requirement: What is not known is left out of the line

A part that is not known SHALL be left out of a person's line. With none of them the line is the name alone, and the name and email while choosing. Someone who has left reads Former Staff, their code and, to a viewer who may read it, the day they left. Where two people would read the same, each SHALL also show their email: to anyone in a list to choose from, and in the box they were just picked in; elsewhere only where both are on the page, and to a viewer who may read it.

#### Scenario: Someone who has left, and two who read the same

```gherkin
Given Hari Nair, code KL-RR-0009 on the staff list, who has left
And two people called "Anu Das", both Staff at Lakeside with no code
When a System Manager looks for "hari"
Then he reads "Hari Nair · Former Staff · KL-RR-0009"
When they look for "anu"
Then one reads "Anu Das · Staff at Lakeside · anu.1@example.test", and the other the same with anu.2@example.test
When the first is chosen on a record
Then the record says "Anu Das · Staff at Lakeside" to the System Manager and to someone who may not read people's records
When both are chosen on it
Then the System Manager reads each with their email, and the other reads neither email
```

#### Scenario: Only the names are known

```gherkin
Given no app that describes people, Farah Ali, and two people called "Anu Das"
When Farah and one Anu comment on a Task
Then a System Manager reads the comments by "Farah Ali" and "Anu Das"
When the other Anu comments too
Then the System Manager reads "Anu Das · anu.1@example.test" and "Anu Das · anu.2@example.test"
And someone who may not read people's records reads names alone
When the System Manager looks for "farah" to choose a person
Then she reads "Farah Ali · farah.a@example.test"
```

### Requirement: One person has one code

A person's code SHALL be the one the app that describes people gives. Without one it SHALL be the person's current employee code, if any. A code kept restricted or hidden from the viewer SHALL NOT be shown, whichever way it comes. Being shown a code gives no right to find people by it (`finding-people`).

#### Scenario: Two codes for one person

```gherkin
Given Arun Prakash, whose code is KL-RR-0001 on the staff list and RR-0001 in the HR system
And Meena, who may read people and the staff list
And Dev, who may read people but not the staff list
When Meena looks for "arun"
Then he reads "Arun Prakash · KL-RR-0001 · Staff"
When Meena looks for "RR-0001"
Then he reads "Arun Prakash · KL-RR-0001 · Staff"
When Dev looks for "arun"
Then he reads "Arun Prakash · KL-RR-0001 · Staff"
When Dev looks for "KL-RR"
Then he finds nobody
When the HR system's codes are hidden
Then Meena looks for "arun" and he reads "Arun Prakash · Staff"
```

### Requirement: Someone from outside reads as what they are

Someone who is not staff SHALL read their position at their company, then their External Label (Consultant, Vendor or Group Company), each where it is known, whether or not an app that describes people answers. With none of the three they SHALL read External once such an app says they are not staff, and never before. None of the three gives any access. A built-in account is never called external.

#### Scenario: A consultant and a vendor

```gherkin
Given Kavya Iyer, a Consultant, Omar Shaikh, a Vendor, and Nila Das, none of them on the staff list
When a System Manager looks for each of them
Then they read "Kavya Iyer · Consultant", "Omar Shaikh · Vendor" and "Nila Das · External"
When the app that describes people cannot answer
Then they read "Kavya Iyer · Consultant", "Omar Shaikh · Vendor" and "Nila Das · nila@example.test"
```

#### Scenario: Someone from a company in the same group

```gherkin
Given Farah Sheikh, not on the staff list, Managing Director at Lakeside Fashions and labelled Group Company
When a System Manager looks for "farah"
Then she reads "Farah Sheikh · Managing Director at Lakeside Fashions · Group Company"
And she may do nothing she could not do before
When the app that describes people cannot answer, and her label is taken off
Then she reads "Farah Sheikh · Managing Director at Lakeside Fashions"
When someone who may not read people's records looks for "farah"
Then she reads "Farah Sheikh · Managing Director at Lakeside Fashions" to them too
When Farah joins the staff as a Buyer at Lakeside, code KL-RR-0012
Then she reads "Farah Sheikh · KL-RR-0012 · Buyer at Lakeside"
```

### Requirement: A slow staff app holds nothing up

An app that describes people SHALL be asked about the people in a list together, never one by one, and waited for only briefly. Its answer SHALL be shared between requests for at most 10 seconds; who may see it is decided on every request, and a late or failed answer is never kept. When it is late, failing or missing, the list SHALL show what the platform itself knows; while it does not answer, a code of the platform's own goes only to a viewer who may read that person.

#### Scenario: The staff app is late

```gherkin
Given Arun Prakash, whose code is KL-RR-0001 on the staff list and RR-0001 in the HR system
And the app that describes people takes 2 seconds to answer
When a System Manager looks for "arun"
Then he reads "Arun Prakash · RR-0001" in less than 1 second
And to someone who may not read people's records he reads "Arun Prakash"
When the app fails instead
Then he still reads "Arun Prakash" to them, and "Arun Prakash · RR-0001" to the System Manager
When the app is turned off
Then he reads the same to both as when it fails
```

#### Scenario: One answer for a page's requests

```gherkin
Given Arun Prakash, whose code is KL-RR-0001 on the staff list, and a HR system that keeps the same code
When a System Manager and someone who may not read people's records look at him within 10 seconds
Then the app that describes people was asked once, and each reads what they may see
When the HR system's codes are hidden
Then the next look shows no code, and the app is not asked again
When 10 seconds have passed
Then the app is asked again
```

#### Scenario: A failure is not kept

```gherkin
Given Arun Prakash, code KL-RR-0001 on the staff list, and a staff app that fails
When a System Manager looks for "arun" to choose a person
Then he reads "Arun Prakash · arun@example.test"
When the app answers again
Then the next look reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside"
```

### Requirement: What someone outside does is asked for on their record

A Person SHALL offer External label, Position and Company, all optional, while the person is new or External, and SHALL NOT offer them for someone on the staff.

#### Scenario: Add someone from outside in one go

```gherkin
Given a System Manager adding a person
When they fill in "Farah Sheikh", Group Company, Managing Director and Lakeside Fashions, and save once
Then the record keeps all three
And her page still offers them
```

### Requirement: A person known by another name reads with both

A Person MAY have a Display Name. Wherever the platform names that person, their name SHALL read as the Display Name with the Full Name in brackets after it; with no Display Name, or one that says the same as the Full Name, it SHALL read as the Full Name alone. Bringing people in from staff records SHALL NOT change a Display Name.

#### Scenario: Asha is known by her short name

```gherkin
Given Ashalatha Menon, code KL-RR-0021, a Cashier at Lakeside, whose Display Name is "Asha"
And Dev Pillai, whose Display Name is "dev  pillai"
When a System Manager looks for each of them
Then they read "Asha (Ashalatha Menon) · KL-RR-0021 · Cashier at Lakeside" and "Dev Pillai"
When Asha comments on a record
Then the comment is by "Asha (Ashalatha Menon)"
When her Full Name is saved again as "Ashalatha K Menon"
Then she reads "Asha (Ashalatha K Menon) · KL-RR-0021 · Cashier at Lakeside"
```

### Requirement: Display Name has the rights of Full Name

Whoever may read a person's Full Name SHALL be able to read their Display Name, and whoever may change the one may change the other; nobody else can.

#### Scenario: Full Name is not theirs to change

```gherkin
Given Ashalatha Menon, whose Display Name is "Asha"
And Meena, who may read Full Name and email in Person and change only the username
When Meena opens Ashalatha's record
Then she reads the Display Name "Asha"
When she changes the Display Name
Then she is refused
```

### Requirement: The line opens nothing

Being told who a person is SHALL give no other right. Their name SHALL be a link only to someone who may open their record. No other part of their record SHALL be told, and being shown a code SHALL NOT let anyone search by it. Someone who isn't signed in SHALL be told nothing.

#### Scenario: Everyone signed in reads the same line

```gherkin
Given Arun Prakash, code KL-RR-0001 on the staff list, who is Staff at Lakeside
And Asha, a cashier, and Kavya, a Consultant, who may read neither people's records nor the staff list nor the stores
When each of them looks for "arun", and opens a record that names him
Then he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside" both times, to both
And his name is not a link, and nothing else about him is told
When they look for "KL-RR-0001"
Then they find nobody
When someone who isn't signed in asks who he is
Then they are refused
```

### Requirement: A place is said with its code and its town

Where the staff app names the columns of a place's record that hold its short code and its town, the line SHALL read the place as its name, its code in brackets and its town, to everyone signed in. An automation is told them only where its own roles read them. What is empty, or said by the name already, SHALL be left out. In a narrow space the town SHALL go first.

#### Scenario: A store somebody has never heard of

```gherkin
Given Arun Prakash, code KL-RR-0001 on the staff list, who is Staff at Lakeside
And the staff app says which columns hold a store's short code and its town, LKS and Kochi
When someone who may read neither the staff list nor the stores looks for "arun" to choose a person
Then he reads "Arun Prakash · KL-RR-0001 · Staff at Lakeside (LKS), Kochi"
And an automation that may not read the stores is told neither
```

### Requirement: A person may carry a line about who they are

A Person MAY have a Description: a line or two, in plain words, about who they are. It SHALL read under their name on their own record, and SHALL NOT be part of how they read where a person is chosen or listed. It SHALL give no access.

#### Scenario: The managing director's brother

```gherkin
Given Ravi Kumar, who is not on the staff list
When a System Manager writes "Brother of the managing director; based in the Kochi office" as his Description and saves
Then his record reads that line under his name
And someone looking for "ravi" still reads "Ravi Kumar · External"
And he may do nothing he could not do before
```
