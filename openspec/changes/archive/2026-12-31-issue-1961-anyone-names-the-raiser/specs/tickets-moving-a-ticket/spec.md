# Moving a ticket

## MODIFIED Requirements

### Requirement: Every move is in the ticket's history

Each start, resolution, reopening and hand-over SHALL be recorded with who made it, when, the state it moved from and to, and the reason; a hand-over SHALL record from whom and to whom. Naming or changing the raiser SHALL be recorded beside them. The ticket's raiser, its current assignee, whoever typed the ticket in and support SHALL be able to read these in the ticket's history (#1492).

#### Scenario: The raiser reads who resolved their ticket

- **WHEN** the assignee resolves the user's private request because "Toner replaced"
- **THEN** the user reads, in the ticket's history, that the assignee moved it from In progress to Resolved because "Toner replaced"
