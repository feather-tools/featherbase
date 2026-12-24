## MODIFIED Requirements

### Requirement: Whoever may read people also finds them by code or username

Everyone finds a person with their line (`person-line`). Someone who may read a person's record SHALL also find them by any employee code of theirs that this viewer may see, and by their username where they may read it. What found the person SHALL be shown beside them where the line does not already say it. Someone who may not read it SHALL NOT find anyone by either, though the line shows them the code.

#### Scenario: Someone who may read people finds them by code or username

```gherkin
Given Priya Raman, whose email is priya@example.test, username is praman and employee code is FP-7788
And Dev Pillai, whose employee code is FP-9900
And Meena, who may read Priya's record but not Dev's
When Meena looks for "fp-7788"
Then she finds Priya Raman, with FP-7788 shown
When she looks for "@praman"
Then she finds Priya Raman, with FP-7788 and @praman shown
When she looks for "priya"
Then she finds Priya Raman with FP-7788 and not @praman
When she looks for "fp-9900"
Then she finds nobody
When she looks for "dev"
Then she finds Dev Pillai by name, with FP-9900 shown
```

### Requirement: Two people with the same name are told apart

Two people who have the same name SHALL each be shown with their line (`person-line`), to everyone who finds them, and with their email where the lines would read the same.

#### Scenario: Two people called Priya Raman

```gherkin
Given two people called "Priya Raman", a Cashier at Lakeside and a Team Leader at Hilltop
And codes EMP-1 and EMP-2 on the staff list
When Asha, who may not read people's records, looks for "priya"
Then she sees "Cashier at Lakeside" beside one, and "Team Leader at Hilltop" beside the other
```

### Requirement: Nothing else about a person opens

Finding people SHALL give no other right. Someone who may not read people's records SHALL NOT reach them by any other way, such as a list, an export or the search bar, and SHALL NOT find, filter or order people by anything but a name or an email address.

#### Scenario: A phone number stays private

```gherkin
Given Priya Raman, whose phone, username and employee code are on her record
And Asha, who may not read people's records
When Asha looks for Priya's phone, username or employee code
Then she finds nobody
When Asha asks for Priya's record, a list of people or a search for "Priya"
Then she learns nothing about her
```
