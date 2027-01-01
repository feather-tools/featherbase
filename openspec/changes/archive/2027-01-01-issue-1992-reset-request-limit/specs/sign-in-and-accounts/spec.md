# Sign In and Accounts

## MODIFIED Requirements

### Requirement: Reset a forgotten password

Requesting a password reset SHALL give the same answer, whether
or not the account exists, and SHALL email a reset link only to an account
that has both an email address and a password. The link works once and stops
working after an hour or after it's used, whichever comes first.

#### Scenario: Request a reset

- **WHEN** a user asks to reset the password for an email that has no
  account
- **THEN** they see the same confirmation as someone whose account does
  exist, and no email is sent

#### Scenario: Account that signs in elsewhere

- **WHEN** someone asks to reset the password of an account that signs in
  only through the HR system
- **THEN** they see the same confirmation, no email is sent, and the account
  gets no password

#### Scenario: Reuse a spent link

- **WHEN** a user follows a reset link a second time after already setting a
  new password with it
- **THEN** the second attempt is refused

## ADDED Requirements

### Requirement: Repeated reset requests are slowed

Featherbase SHALL refuse further requests for a reset email for a while, and send nothing, once too many have come for the same name from the same place, or too many from one place in all. The refusal SHALL tell the person to try again later, and SHALL read the same whether or not the account exists.

#### Scenario: Flooding someone with reset emails

```gherkin
Given Asha has an account with a password and the email "asha@example.com", and nobody has "nobody@example.com"
When someone asks five times within a quarter of an hour for a reset email to each address
Then every request is confirmed, and Asha has five emails
When they ask once more for each address
Then both are refused in the same words, and told to try again later
And Asha still has five emails
```

#### Scenario: Asking for many names from one place

```gherkin
Given someone has asked for reset emails for as many different names as one place may
When they ask for one more name, Asha's
Then the request is refused, and Asha gets no email
And a request for Asha from another place is confirmed, and she gets one email
```
