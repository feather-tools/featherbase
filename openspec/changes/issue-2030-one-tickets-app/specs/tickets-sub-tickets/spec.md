# tickets-sub-tickets Specification

## MODIFIED Requirements

### Requirement: Sub-tickets are grouped under their parent

The queue SHALL list only tickets without a parent, a parent's row counting its sub-tickets and how many are open; a search SHALL still find a sub-ticket. A parent's page SHALL list its sub-tickets, each a link with its state, open ones first, and a sub-ticket's page SHALL link to its parent (#1397).

#### Scenario: The queue shows the parent once

- **WHEN** a ticket has three sub-tickets, two of them open
- **THEN** the queue lists the parent, reading "2 of 3 open", and none of the three

#### Scenario: A search finds a sub-ticket

- **WHEN** someone searches for a sub-ticket's title
- **THEN** the queue lists it, and its page names its parent
