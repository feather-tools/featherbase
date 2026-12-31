# Tickets type transitions

## MODIFIED Requirements

### Requirement: A ticket type chooses who reads its details
A ticket's details and history SHALL be readable by everyone who can see the ticket, unless its type is made
private. A private type's details SHALL be read by the raiser, whoever typed the ticket in, support and the people
the ticket names (below); its full history by support only; and everyone else sees only which actions were taken. Built-in types, such as
access requests, are private. A ticket raised while its type was private stays private until support opens it,
with its history.

#### Scenario: Data Quality Issue details are open to everyone

```gherkin
Given Anjali raised a Data Quality Issue for SAP, assigned to Bala
When Bala asks "Which plant?" and Anjali answers "Plant 1100"
Then a colleague reads the question and "Plant 1100"
```

#### Scenario: A private type shows others only the actions

```gherkin
Given the Data Quality Issue type is private
And Anjali raised a Data Quality Issue for SAP, assigned to Bala
When Bala asks "Which plant?" and Anjali answers "Plant 1100"
Then a colleague sees that a question was asked and answered, but not "Plant 1100"
```
