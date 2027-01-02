# Tickets assignment email

## ADDED Requirements

### Requirement: Tickets tells people in the bell
Whoever is assigned a ticket by someone else SHALL also have a notice of it, beside the email. Whoever raised a ticket SHALL have a notice when someone else closes it, and no email.

#### Scenario: Colleague is assigned a ticket

```gherkin
Given Anjali has raised a ticket that support can assign
When support assigns Anjali's ticket to Colleague
Then Colleague has one notice about the ticket, from support, that says nothing of its description
```

#### Scenario: Anjali's ticket is closed

```gherkin
Given Anjali has raised a ticket that support can assign
When support resolves Anjali's ticket
Then Anjali has one notice, from support, that her ticket is resolved
And nobody is emailed about the ticket
```

#### Scenario: Anjali closes her own ticket

```gherkin
Given Anjali has raised a ticket that support can assign
When Anjali cancels her ticket
Then nobody has a notice about the ticket
```
