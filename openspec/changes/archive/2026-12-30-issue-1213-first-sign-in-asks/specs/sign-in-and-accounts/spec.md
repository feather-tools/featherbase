## ADDED Requirements

### Requirement: A first sign-in asks before it makes a second person

Where the instance has a staff service with a roster, someone who signs in with a Google or Microsoft account that nobody here has, on a domain the method allows, SHALL be asked whether they have that service's ID before a person is made. Signing in with the service SHALL link the account to the person it opens, and give them its address where they have none and nobody else has it. Saying that they have none SHALL go on as before, and be kept in the activity log.

#### Scenario: A member of staff first uses Google

```gherkin
Given Meena Das is on the staff list, with no email
When she signs in with Google as "meena@example.com", which nobody here has
Then she is asked whether she has a StyleHR ID, and nobody is made
When she signs in with her StyleHR ID and password
Then she is signed in as the Meena Das of the staff list, whose email is now "meena@example.com"
And the next time, Google alone signs her in as the same person
```

#### Scenario: Someone who is not on the staff

```gherkin
Given a visitor signs in with Google as "visitor@example.com", which nobody here has
When they say that they don't have a StyleHR ID
Then they are signed in as a new person, and what they said is in the activity log
And they are not asked again
```

### Requirement: Only the staff service's yes links a first sign-in

The account SHALL be linked only when the staff service accepts the ID and password given, never because a name or an address matches. The question SHALL be answered only in the browser that signed in, within ten minutes. It SHALL not be asked while the service is in test mode, which accepts any password.

#### Scenario: Somebody else's ID

```gherkin
Given a visitor signs in with Google as "visitor@example.com", which nobody here has
When they give the StyleHR ID of Meena Das with a wrong password
Then they are refused in the words of any failed sign-in, and nothing is linked
And they can still say that they don't have a StyleHR ID
```

#### Scenario: Another browser

```gherkin
Given a visitor signs in with Google as "visitor@example.com", which nobody here has
When another browser answers, or this one with an answer of its own making
Then it is told to sign in again, and nobody is made or linked
```
