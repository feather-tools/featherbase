# Transactional Runtime Actions

## REMOVED Requirements

### Requirement: A System Manager's action can hand over a row
**Reason**: Tickets names a raiser for anyone who reads the ticket (#1961).
**Migration**: "An action can hand over a row".

## MODIFIED Requirements

### Requirement: Only someone who reads the row names its readers

The host SHALL refuse to name readers for a caller who cannot read the row, and SHALL leave alone every share a person gave. When Tickets has just handed over a ticket's request, the readers of that request and of that ticket's history SHALL follow the change though the caller no longer reads them.

#### Scenario: Someone who cannot read the row cannot name its readers

- **WHEN** the action runs for someone who cannot read the row
- **THEN** it is refused and nobody is named

#### Scenario: A person's share outlives the app's named readers

- **WHEN** a person has shared the row with a colleague, and an action then names other readers
- **THEN** the colleague still opens the row

## ADDED Requirements

### Requirement: An action can hand over a row

An action SHALL be able to make an enabled person the creator of one row of a Table the app declares, so that a grant on rows a person created follows the row. The host SHALL refuse this when the calling person does not hold the System Manager role. One exception SHALL stand: the two actions of Tickets that name a ticket's raiser hand over that ticket's private request for a caller who can read it, and nothing else.

#### Scenario: A row handed over follows its new creator

- **WHEN** a System Manager's action hands a row of the app's own Table to a person
- **THEN** that person reaches it through a grant on rows they created, and its earlier creator no longer does

#### Scenario: Anyone else is refused

- **WHEN** the action runs for someone who does not hold the System Manager role
- **THEN** the row stays with its creator

#### Scenario: A ticket's raiser is named by someone who can read it

- **WHEN** Tickets changes a private ticket's raiser for its assignee, who holds no System Manager role
- **THEN** the request is handed over, and for someone who cannot read it the host refuses, whatever Tickets asks

### Requirement: Only naming a ticket's raiser finds or adds a person

The host SHALL let the two actions of Tickets that name a ticket's raiser, and no other app or action, ask for the person with an email address, who is added when nobody has it. Only the address and a name SHALL be taken. An address that is taken by somebody the person search would not offer, such as somebody who has left, SHALL be refused in the same words, whoever it is.

#### Scenario: Any other action asks

- **WHEN** another action of Tickets, or an action of another app, asks for the person with an address
- **THEN** it is refused and nobody is added

#### Scenario: The refusal names nobody

- **WHEN** the address belongs to somebody who is disabled, or is the one somebody else signs in with
- **THEN** both are refused in the same words, which say neither who nor why
