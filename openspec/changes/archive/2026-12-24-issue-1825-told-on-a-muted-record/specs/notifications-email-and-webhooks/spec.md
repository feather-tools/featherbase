# Notifications, Email and Webhooks

## MODIFIED Requirements

### Requirement: Be told about a question you are part of

A question SHALL tell the person it is for when it is asked, passed to them or asked again, and tell the person who asked when it is answered. Muting the record's conversation hides neither.

#### Scenario: Ravi is asked, Asha is answered

```gherkin
Given Ravi muted the conversation on the order "Racks"
When Asha asks Ravi "Which supplier?" on "Racks" and Ravi answers it
Then Ravi was told that Asha has a question for him
And Asha was told that Ravi answered her question
```

#### Scenario: Asha is answered on a record she muted

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", and then muted its conversation
When Dev comments "They arrived, @asha-1654" on "Racks" and Ravi answers the question
Then Asha is told that Ravi answered her question, and nothing about Dev's comment
```
