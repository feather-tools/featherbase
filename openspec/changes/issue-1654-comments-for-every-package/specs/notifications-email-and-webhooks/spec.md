# Notifications, Email and Webhooks

## MODIFIED Requirements

### Requirement: Get notified when you're mentioned in a comment

Mentioning someone by name in a comment SHALL leave them an in-app
notification linking back to the row, and their unread count updates without
reloading the page. It does not when that person muted the row's
conversation, or the comment is a note its writer keeps to themselves.

#### Scenario: Mention someone in a comment

- **WHEN** a user mentions a teammate by name in a comment on a row
- **THEN** that teammate gets a notification about the mention

## ADDED Requirements

### Requirement: Be told about a question you are part of

A question SHALL tell the person it is for when it is asked, passed to them or asked again, and tell the person who asked when it is answered.

#### Scenario: Ravi is asked, Asha is answered

```gherkin
Given Ravi muted the conversation on the order "Racks"
When Asha asks Ravi "Which supplier?" on "Racks" and Ravi answers it
Then Ravi was told that Asha has a question for him
And Asha was told that Ravi answered her question
```

### Requirement: One reminder when nobody answered by the date

A question can say when its answer is needed. Once that day has passed without an answer, the person who asked and the person it is with SHALL each get one reminder.

#### Scenario: The day passes

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and nobody answered
When the daily work of the system runs twice
Then Asha and Ravi each have one reminder about it
```

#### Scenario: Answered in time

```gherkin
Given Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and Ravi answered
When the daily work of the system runs twice
Then nobody is reminded
```

### Requirement: Choose how much a conversation tells you

The user SHALL be able to follow a record's conversation (told about every comment), hear only when named, or mute it (told only about questions they asked or were asked, reminders included). They follow it by themselves once they comment on it; otherwise they hear only when named. Someone who follows a record, or has a question on it, and can no longer open it is told nothing.

#### Scenario: Ravi follows once he comments

```gherkin
Given Ravi commented on the order "Racks"
When Asha comments "They arrived" on "Racks"
Then Ravi is told, once, that Asha commented
```

#### Scenario: Ravi mutes it

```gherkin
Given Ravi commented on the order "Racks" and then muted its conversation
When Asha comments "They arrived, @ravi-1654" on "Racks"
Then Ravi is told nothing
```

#### Scenario: Commenting keeps Ravi's own choice

```gherkin
Given Ravi muted the conversation on the order "Racks"
When Ravi comments "Seen" on "Racks"
Then its conversation is still muted for him
```

#### Scenario: Ravi can no longer open the record

```gherkin
Given Ravi commented on the order "Racks", and can no longer open it
When Asha comments "They arrived" on "Racks"
Then Ravi is told nothing
```
