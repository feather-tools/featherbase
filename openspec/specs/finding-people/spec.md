# finding-people Specification

## Purpose
Working together starts with naming a colleague: to mention them, give them work, share a record with them or filter a list by them. Everyone who signs in can find anyone by name, in every app. What they learn is a name and an email address, and nothing else about the person.

## Requirements

### Requirement: Find anyone by name, from any app

Anyone signed in SHALL be able to find a person by part of their name or email address, wherever a person is asked for, without the right to read people's records. An app declares nothing for this. The answer is a short list. Someone who isn't signed in finds nobody.

#### Scenario: Find a colleague by name

```gherkin
Given Priya Raman, whose email is priya@example.test
And Asha, who may not read people's records
When Asha looks for "priya"
Then she finds "Priya Raman" with priya@example.test
When she looks for "priya@exam"
Then she finds "Priya Raman" with priya@example.test
```

#### Scenario: Someone who isn't signed in finds nobody

```gherkin
Given Priya Raman, whose email is priya@example.test
When someone who isn't signed in looks for "priya"
Then they are refused
```

### Requirement: Whoever may read people also finds them by code or username

Someone who may read a person's record SHALL find that person with their line (`person-line`). They SHALL also find them by any employee code of theirs that this viewer may see, and by their username where they may read it. What found the person SHALL be shown beside them where the line does not already say it. Someone who may not read it SHALL NOT find anyone by it, and nothing in their answer SHALL differ because of it.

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

### Requirement: Whoever is found can be chosen

A person someone is offered SHALL be accepted when they are then mentioned, assigned to, shared with or saved on a record, however little of that person's record the chooser may read.

#### Scenario: Share with a colleague found by name

```gherkin
Given Priya Raman, whose email is priya@example.test
And Asha, who may read people's names but nothing else of their records
When Asha looks for "priya" and shares her own Task with the person she finds
Then the Task is shared with Priya
```

### Requirement: Only people who still work here are offered

Someone switched off SHALL NOT be offered, and neither are automations. The name of someone switched off SHALL still show on the records that name them.

#### Scenario: Someone who has left

```gherkin
Given a Task led by Priya Raman, who has since been switched off
When Asha, who may not read people's records, looks for "priya"
Then she finds nobody
And the Task still shows her "Priya Raman"
```

### Requirement: Nothing else about a person opens

Finding people SHALL give no other right. Someone who may not read people's records SHALL NOT reach them by any other way, such as a list, an export or the search bar, and SHALL NOT find, filter or order people by anything that isn't shown to them.

#### Scenario: A phone number stays private

```gherkin
Given Priya Raman, whose phone, username and employee code are on her record
And Asha, who may not read people's records
When Asha looks for Priya's phone, username or employee code
Then she finds nobody
When Asha asks for Priya's record, a list of people or a search for "Priya"
Then she learns nothing about her
```

### Requirement: Viewing as someone finds what they would

While a person views or acts as someone else, finding people SHALL give what it gives that person.

#### Scenario: A System Manager views as Asha

```gherkin
Given Asha, who may not read people's records
When a System Manager views as Asha and looks for "priya"
Then they find exactly what Asha finds
And Priya's name is not a link to her record
```

### Requirement: Found by either name

A person with a Display Name SHALL be found by it and by their Full Name, wherever people are searched for, by whoever can find them at all.

#### Scenario: Looking for the short name

```gherkin
Given Ashalatha Menon, whose Display Name is "Tuli"
And Meena, who may not read people's records
When Meena looks for "tuli" to choose a person, and "menon"
Then both find "Tuli (Ashalatha Menon)"
When a System Manager looks for "tuli" in search, in the list of people, in View as, to mention someone and among MotherDuck suggestions for "tuli"
Then each finds "Tuli (Ashalatha Menon)"
```
