# Tickets workspace

## ADDED Requirements

### Requirement: A ticket's history leads to the people in it

Each person a ticket's history names SHALL lead to their record for a user who may open it. For anyone else the name SHALL be plain text.

#### Scenario: Open whoever wrote a note

```gherkin
Given Support assigned Anjali's ticket to Bala and wrote a note on it
And the user is support staff who may read people
When the user looks at the ticket's history
Then Support's name leads to their record, on the note and on the assignment
And Bala's name leads to his record
```

#### Scenario: The names are plain text for someone who may not read people

```gherkin
Given Support assigned Anjali's ticket to Bala and wrote a note on it
And the user is support staff who may not read people
When the user looks at the ticket's history
Then Support's and Bala's names are plain text
```
