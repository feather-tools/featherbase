## ADDED Requirements

### Requirement: An app can ask whether one person is reached by email

Featherbase SHALL tell an app's reads and actions whether an email sent now would reach one person: the site sends
email, and the person is enabled and has an address. The answer SHALL be only yes or no, never the address or the
reason (#1829).

#### Scenario: A person who can be reached

- **WHEN** an app asks about an enabled person with an address, on a site with a mail server
- **THEN** the answer is yes

#### Scenario: A person who cannot be reached

- **WHEN** the person has no address, is disabled or is unknown, or the site has no mail server
- **THEN** the answer is no, and the app is not told which
