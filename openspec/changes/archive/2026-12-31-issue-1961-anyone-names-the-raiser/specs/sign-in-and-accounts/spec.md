# Sign In and Accounts

## ADDED Requirements

### Requirement: Somebody added by their address waits to be let in
A person added because somebody named their email address, as when a ticket is raised for them, SHALL have no way to sign in until an administrator gives them one. No sign-in method SHALL open their account, or make a second one, because it knows that address, whatever rule the method follows for people it does not know. Once let in, they SHALL find what is already theirs.

#### Scenario: Google admits everybody of the company

```gherkin
Given a ticket was raised for "meena@example.test", who was added to Featherbase
And Google sign-in makes an account for anybody at "example.test"
When Meena signs in with the Google account "meena@example.test"
Then she is refused, and nothing is linked to her account
```

#### Scenario: The staff list knows the address

```gherkin
Given a ticket was raised for "meena@example.test", who was added to Featherbase
And the HR system makes an account for anybody on the staff list, where Meena signs in as "meena@example.test"
When Meena signs in with the HR system
Then she is refused, and no second person is made
```

#### Scenario: Let in by an administrator, their ticket waits for them

```gherkin
Given a ticket was raised for "meena@example.test", who was added to Featherbase
When an administrator lets Meena sign in with Google
And Meena signs in with the Google account "meena@example.test"
Then she is signed in as the person who was added, and the ticket is in her own list
```
