## ADDED Requirements

### Requirement: Adding a person offers their first sign-in

When an administrator who manages the system adds a person whose address a switched-on Microsoft or Google sign-in
allows, the form SHALL offer that first sign-in, already on, and the administrator can turn it off. Nothing is offered
for an address no such method allows (#1828).

#### Scenario: The address is allowed for Microsoft

- **WHEN** the administrator adds a person with an address on a domain Microsoft sign-in allows, and saves
- **THEN** the form has said they can sign in with Microsoft, and the person's first Microsoft sign-in opens their account

#### Scenario: The administrator turns it off

- **WHEN** the administrator turns the offer off before saving
- **THEN** the person is added, and their Microsoft sign-in is refused as for anyone nobody set up

#### Scenario: The address is not allowed, or the method is off

- **WHEN** the address is on another domain, or the method that allows it is switched off
- **THEN** no first sign-in is offered, and none is set up

### Requirement: A person's record says when their first sign-in is not set up

The record of a person who has never signed in, and whose address a switched-on Microsoft or Google sign-in allows,
SHALL say when that first sign-in is not set up, with one button that sets it up. Only an administrator who manages the
system sees it (#1828).

#### Scenario: Set it up from the record

- **WHEN** the administrator opens the record of a person added earlier who never signed in, and presses the button
- **THEN** the note goes, and the person's first sign-in opens their account

#### Scenario: Nothing to set up

- **WHEN** the person has signed in before, is disabled, or has an address no switched-on method allows
- **THEN** the record says nothing about a first sign-in

### Requirement: A refused first sign-in says what to do

When a Microsoft or Google sign-in is refused because nobody set it up, the sign-in page SHALL say what the person asks
their administrator to do: open their Person page, and which button to press. It SHALL NOT say whether an account
exists beyond what the refusal already says, or whose it is (#1828).

#### Scenario: Refused because the address is in use

- **WHEN** someone signs in with Microsoft using the address of a person nobody set up for it
- **THEN** they are refused, and told to ask their administrator to press Set Up beside Microsoft on their Person page
