# Tickets assignment email

## REMOVED Requirements

### Requirement: Support assigns from the ticket's header, after confirming

**Reason**: Support confirmed every assignment to guard against the rare wrong one. It is now one step, and the wrong one is taken back.
**Migration**: None. The mail rules stay as they were.

## ADDED Requirements

### Requirement: Support assigns in one step

Support SHALL assign a ticket by choosing one of the people tickets can be assigned to, or nobody, and the choice SHALL be saved at once, under the mail rules above. Where the ticket was with nobody, or with the person assigning it, they SHALL be offered to take it back.

#### Scenario: Taking back an assignment

```gherkin
Given Anjali has raised a ticket that support can assign
And Colleague is listed as someone tickets can be assigned to
When support assigns the ticket to Colleague on the ticket screen
And support takes it back
Then the ticket is with nobody again
```

#### Scenario: Giving a ticket to nobody

```gherkin
Given Anjali has raised a ticket that support has assigned to Colleague
When support gives the ticket to nobody on the ticket screen
Then the ticket is with nobody, and nobody else is emailed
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
