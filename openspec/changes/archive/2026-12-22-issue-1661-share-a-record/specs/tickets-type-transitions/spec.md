# Tickets type transitions

## ADDED Requirements

### Requirement: Share a private ticket
The person who raised a private ticket, the person it is assigned to and support SHALL each be able to share it. The person it is shared with reads its details, never support's own notes, until the share ends or is taken back, whoever the ticket is assigned to since. The ticket's history SHALL say who shared it with whom.

#### Scenario: The assignee shares a private ticket

```gherkin
Given the Data Quality Issue type is private
And Anjali raised a Data Quality Issue for SAP, assigned to Bala, which Meera cannot read
When Bala shares it with Meera
Then Meera reads the ticket's details, but not support's history
And Anjali sees in its history that Bala shared it with Meera
When support reassigns the ticket to Colleague
Then Meera still reads the ticket's details, and Bala no longer does
When support takes the share back
Then Meera no longer reads them
```
