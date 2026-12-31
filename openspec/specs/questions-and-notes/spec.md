# questions-and-notes Specification

## Purpose
One page, for each person, of what they were asked, what they asked, what they noted and what was decided, from every record they can open, whichever app it belongs to.

## Requirements

### Requirement: Questions to me

The user SHALL find every question that is with them in one place, whichever record it was asked on, with a count of those still waiting for an answer. A question leaves the count once it is answered, and the list once it is closed or passed on.

#### Scenario: Two questions wait for Ravi

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks" and "Who has the key?" on the store "Lakeside"
When Ravi looks at the questions to him
Then both questions are there, each naming its record, and the count is 2
```

#### Scenario: Ravi answers one

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks" and "Who has the key?" on the store "Lakeside"
When Ravi answers "Which supplier?"
Then "Which supplier?" is still there, answered, after "Who has the key?"
And the count is 1
```

### Requirement: Questions I asked

The user SHALL find every question they asked, with who it is with now and whether it is open, answered or closed.

#### Scenario: Asha follows up

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and Ravi passed it on to Dev
When Asha looks at the questions she asked
Then "Which supplier?" is there, open, and with Dev
```

### Requirement: My notes

The user SHALL find every note they wrote, on any record, and be able to search them by their words.

#### Scenario: Asha finds a link again

```gherkin
Given Asha kept the note "Repair form: https://example.com/form" on the store "Lakeside" and the note "Call before noon" on the order "Racks"
When Asha searches her notes for "repair"
Then she finds the note on "Lakeside" and not the other
```

### Requirement: Decisions

The user SHALL find the decisions made on the records they follow, and on request those on every record they can open.

#### Scenario: Asha follows one of two records

```gherkin
Given Asha follows the order "Racks" and not the store "Lakeside", and each has a decision by Ravi
When Asha looks at decisions
Then she finds the one on "Racks"
And when she asks for every record she can open, she finds both
```

### Requirement: Nothing from a record you can't open

The collected lists and the count SHALL leave out everything on a record the user can't open, even what they wrote there or were asked there before.

#### Scenario: Ravi loses access to the store

```gherkin
Given Asha asked Ravi "Who has the key?" on the store "Lakeside"
When Ravi can no longer open "Lakeside"
Then the question is not among the questions to him, and the count is 0
```

### Requirement: What is being written is kept

What the user is writing under a question SHALL stay until they send it or cancel it, while they search, change list, or while someone else changes the question.

#### Scenario: The question is closed while Ravi writes

```gherkin
Given Ravi has answered "Which supplier?", which Asha asked, and is writing a reply under it
When Asha closes the question
Then Ravi's list still shows it, with the reply as written
And it leaves the list once Ravi cancels
```

### Requirement: A record opens where the user can use it

The record a question, note or decision is about SHALL open on its app's own page, for a System Manager too. Where the app has no page for it, it opens in the Admin for a user who can use the Admin, and its name SHALL be plain text for one who can't.

#### Scenario: Someone without the Admin finds a note they made on a ticket

```gherkin
Given the user can't use the Admin
And has a note on the ticket "Freezer alarm" and one on the errand "Call the electrician", whose table has no page of its own
When the user opens their notes
Then "Freezer alarm" leads to its page in Tickets
And "Call the electrician" is plain text
```

#### Scenario: A System Manager finds a note they made on a ticket

```gherkin
Given a System Manager has a note on the ticket "Freezer alarm"
When they open their notes
Then "Freezer alarm" leads to its page in Tickets
```

### Requirement: One page, one step from any screen

The user SHALL reach their questions, notes and decisions from one row in the sidebar, on the Admin's screens and on every app's page. The row shows how many questions wait for their answer. It is folded until the user unfolds it, and stays as they left it. A question can be answered where it is listed.

#### Scenario: Ravi answers from the page

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks" and "Who has the key?" on the store "Lakeside"
When Ravi opens Questions And Notes and answers "Which supplier?" there
Then the sidebar's number goes from 2 to 1
And Asha sees "Which supplier?" as answered
```
