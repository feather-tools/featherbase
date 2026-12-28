# Comments and History

## ADDED Requirements

### Requirement: Close a question that no longer matters

The person who asked SHALL be able to close their question while it still waits for an answer, and say why if they like. Nobody else can. The question then shows as closed without an answer, with the reason under it for everyone who can open the record, and it no longer waits for anybody. If it was answered in the meantime it is not closed, so that no answer goes unread.

#### Scenario: Asha found it out herself

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Asha closes the question, saying "Found it on the bill"
Then the question is closed without an answer, and "Found it on the bill" is under it
And no question waits for Ravi
```

#### Scenario: Ravi can't close a question he was asked

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks"
When Ravi tries to close the question, saying "Not mine"
Then it is refused, and the question still waits for Ravi
```

#### Scenario: Ravi answered first

```gherkin
Given Asha is saying why her question "Which supplier?" to Ravi on the order "Racks" is no longer needed
And Ravi answers "The second one"
When Asha closes the question
Then it is refused because the question has an answer now, and her words are still there
```
