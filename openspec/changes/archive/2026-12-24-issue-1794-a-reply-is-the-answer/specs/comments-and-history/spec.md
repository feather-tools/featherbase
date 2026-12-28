## MODIFIED Requirements

### Requirement: Ask someone a question

A question SHALL name the one person it is for, and stay open until it is answered. It can only be asked of, or passed on to, someone who can open the record and comment on it. The first reply from anyone who may comment there, other than the person who asked, is its answer; what is said after that only adds to the talk.

#### Scenario: Ravi answers

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi replies "The second one"
Then the question is answered, with "The second one" as its answer
```

#### Scenario: Asha adds a word to her own question

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Asha replies "For the tall racks" to her question
Then the question still waits for Ravi, with "For the tall racks" in its thread
```

#### Scenario: Someone who can't open the record

```gherkin
Given Meena can't open the order "Racks"
When Asha asks Meena "Which supplier?" on "Racks"
Then it is refused because Meena can't open it, and nothing is asked
```
