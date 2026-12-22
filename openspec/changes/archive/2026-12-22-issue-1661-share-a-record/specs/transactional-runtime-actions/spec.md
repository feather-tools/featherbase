# Transactional Runtime Actions

## MODIFIED Requirements

### Requirement: Only someone who reads the row names its readers

The host SHALL refuse to name readers for a caller who cannot read the row, and SHALL leave alone every share a person gave.

#### Scenario: Someone who cannot read the row cannot name its readers

- **WHEN** the action runs for someone who cannot read the row
- **THEN** it is refused and nobody is named

#### Scenario: A person's share outlives the app's named readers

- **WHEN** a person has shared the row with a colleague, and an action then names other readers
- **THEN** the colleague still opens the row

### Requirement: A read asks whether its caller was named a reader

An app's action or read SHALL be able to ask whether its caller reads a row because an app named them or a person shared it with them, and the answer SHALL be no once that row no longer opens for them.

#### Scenario: A colleague who was not named

- **WHEN** a read asks for someone who reads the row only through their own role
- **THEN** the answer is no

#### Scenario: A colleague it was shared with

- **WHEN** a read asks for someone a person shared the row with
- **THEN** the answer is yes, and no once the share is taken back
