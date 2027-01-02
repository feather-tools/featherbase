# Tickets assignment email

## REMOVED Requirements

### Requirement: Support assigns from the ticket's header, after confirming

**Reason**: A ticket is now given to somebody from the list, the board and many at once too, and each of them asks. Taking a ticket nobody has is done at once. The requirement below replaces it.
**Migration**: None. The mail rules stay as they were.

## ADDED Requirements

### Requirement: Assigning asks before it tells or takes

Before a ticket is given to somebody, wherever that is done, Tickets SHALL ask, naming the person and saying whether they are emailed. It SHALL also ask before a ticket is taken from somebody, or its assignee removed. Until the answer is yes nothing SHALL be saved and nobody emailed. Support taking a ticket that nobody has SHALL NOT be asked.

#### Scenario: Picking a person asks before anything is saved

```gherkin
Given Anjali has raised a ticket that support can assign
And Colleague is listed as someone tickets can be assigned to
When support picks Colleague as the assignee on the ticket screen
Then the ticket screen asks "Assign to Colleague and email them?"
And nobody is emailed about the ticket
```

#### Scenario: Cancelling keeps the ticket as it was

```gherkin
Given Anjali has raised a ticket that support can assign
And Colleague is listed as someone tickets can be assigned to
When support picks Colleague as the assignee on the ticket screen
And support closes the question
Then the ticket is still with nobody, and nobody is emailed
```

#### Scenario: Removing the assignee asks with Remove

```gherkin
Given Anjali has raised a ticket that support has assigned to Colleague
When support picks Nobody on the ticket screen
Then the ticket screen asks "Remove the assignee?"
And when support removes the assignee, the ticket is with nobody, and nobody else is emailed
```

### Requirement: An assignment can be taken back
Where the ticket was with nobody, or with the person assigning it, they SHALL be offered to take it back.

#### Scenario: Taking back an assignment

```gherkin
Given Anjali has raised a ticket that support can assign
And Colleague is listed as someone tickets can be assigned to
When support assigns the ticket to Colleague on the ticket screen
And support takes it back
Then the ticket is with nobody again
```

## MODIFIED Requirements

### Requirement: There is one way to assign, and only support has it
Anyone who is not support SHALL see a ticket's assignee as plain text. The form that changes what was asked SHALL NOT offer an assignee.

#### Scenario: The requester sees the assignee as text

```gherkin
Given Anjali has raised a ticket that support can assign
When Anjali opens her ticket on the ticket screen
Then Anjali sees that nobody has the ticket, with no way to assign it
```
