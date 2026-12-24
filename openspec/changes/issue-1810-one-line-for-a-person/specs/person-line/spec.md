## ADDED Requirements

### Requirement: A person reads the same wherever they are described

Wherever a person is shown with who they are, the line SHALL read their name, then code · role at place, to a viewer who may read that person's record. It SHALL be the same for a person being chosen, one already chosen on a record and one linked to something. A part that is not known, or that the viewer may not read, is left out; with none of them, the email. Someone who has left reads Former Staff, the day they left and their code. Where two people in a list would read the same, each SHALL also show their email. A name inside a sentence or a list column stays a name.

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
Then its lead reads "Arun Prakash"
```

### Requirement: One person has one code

A person's code SHALL be the one the app that describes people gives, where the viewer may read it: it is among the person's identifiers this viewer may see, or on a record of that person this viewer may open, or the viewer may read everything. Otherwise it SHALL be the person's current employee code that the viewer may see, if any. A code kept restricted or hidden from the viewer SHALL NOT be shown, whichever way it comes.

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
Then he reads "Arun Prakash · RR-0001 · Staff"
When Dev looks for "KL-RR"
Then he finds nobody
When the HR system's codes are hidden
Then Meena looks for "arun" and he reads "Arun Prakash · Staff"
```

### Requirement: Someone from outside reads External

Someone the app that describes people says is not staff SHALL read External and their External Label (Consultant or Vendor), in place of code, role and place, to a viewer who may read their record. With no label, or where two such people share a name, their email is added. Where no app describes people, or the app cannot say, nothing SHALL call them External.

#### Scenario: A consultant

```gherkin
Given Kavya Iyer, a Consultant, and Nila Das, neither of them on the staff list
When a System Manager looks for "kavya"
Then she reads "Kavya Iyer · External · Consultant"
When they look for "nila"
Then she reads "Nila Das · External · nila@example.test"
When the app that describes people cannot answer
Then Kavya reads "Kavya Iyer · kavya@example.test"
```

### Requirement: A slow staff app holds nothing up

An app that describes people SHALL be asked once for everyone in a list, and waited for only briefly. When it is late, failing or missing, the list SHALL show what the platform itself knows.

#### Scenario: The staff app is late

```gherkin
Given Arun Prakash, whose code is KL-RR-0001 on the staff list and RR-0001 in the HR system
And the app that describes people takes 2 seconds to answer
When a System Manager looks for "arun"
Then he reads "Arun Prakash · RR-0001" in less than 1 second
```
