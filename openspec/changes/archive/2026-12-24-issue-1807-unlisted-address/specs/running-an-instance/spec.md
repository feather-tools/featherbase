## ADDED Requirements

### Requirement: A page on an unlisted address moves to the listed one

A page opened on an address the instance's list does not name SHALL move to its first listed Admin address, keeping the page and
what follows it, before anyone signs in. Calls that are not pages SHALL still answer there. An instance with no list SHALL move nothing.

#### Scenario: A link on the second address, signed out

- **WHEN** a signed-out person opens a link to a page on an unlisted address and signs in
- **THEN** they are on that page, on the listed address

#### Scenario: The same link again

- **WHEN** a person signed in on the listed address opens that link
- **THEN** the page opens without asking them to sign in

#### Scenario: An agent on the second address

- **WHEN** an agent calls the instance over MCP on an unlisted address
- **THEN** it is answered there, as before
