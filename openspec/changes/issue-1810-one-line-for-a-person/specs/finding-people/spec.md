## MODIFIED Requirements

### Requirement: Whoever may read people also finds them by code or username

Someone who may read a person's record SHALL find that person with their line (`person-line`), and SHALL also find them by their current employee code, unless the code is restricted or hidden from them, by the code on a record of theirs that this viewer may open, and by their username where they may read it. What found the person SHALL be shown beside them where the line does not already say it. Someone who may not read it SHALL NOT find anyone by it, and nothing in their answer SHALL differ because of it.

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
Then she finds Dev Pillai by name
```

### Requirement: Two people with the same name are told apart

Where two people who can be found have the same name, each SHALL also be shown, to someone who may not read their record, with their job and store, where an app says what those are. To such a viewer nobody else's job and store are shown.

#### Scenario: Two people called Priya Raman

```gherkin
Given two people called "Priya Raman", a Cashier at Lakeside and a Team Leader at Hilltop
And "Dev Pillai", a Cashier at Lakeside
When Asha, who may not read people's records, looks for "priya"
Then she sees "Cashier at Lakeside" beside one, and "Team Leader at Hilltop" beside the other
When she looks for "dev"
Then she sees no job and no store
```
