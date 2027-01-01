# Tables and Fields

## ADDED Requirements

### Requirement: Submitting and cancelling are saves like any other

When a row is submitted or cancelled, the Table's own checks SHALL run as on any save: a script attached to the Table, and an app's rules. A check that refuses SHALL leave the row at the stage it was in.

#### Scenario: A script refuses the submission

```gherkin
Given a draft expense with no amount
And a script on expenses that refuses a submitted expense with no amount
When the expense is submitted
Then the submission is refused with the script's message
And the expense is still a draft
```

#### Scenario: An expense with an amount is submitted

```gherkin
Given a draft expense for 200
And a script on expenses that refuses a submitted expense with no amount
When the expense is submitted
Then the expense is submitted
```

#### Scenario: A script refuses the cancellation

```gherkin
Given a submitted expense for 200
And a script on expenses that refuses a cancelled expense
When the expense is cancelled
Then the cancellation is refused with the script's message
And the expense is still submitted
```

### Requirement: A rename is a save like any other

When a row is renamed, the Table's own checks SHALL run as on any save, on the row under its new id. A check that refuses SHALL leave the row, its lines and every link to it as they were.

#### Scenario: A script refuses the new id

```gherkin
Given the customer "Acme" with an order that links to it
And a script on customers that refuses an id longer than ten letters
When the customer "Acme" is renamed "Acme Corporation"
Then the rename is refused with the script's message
And the customer is still "Acme"
And the order still links to "Acme"
```

#### Scenario: A new id the script allows

```gherkin
Given the customer "Acme" with an order that links to it
And a script on customers that refuses an id longer than ten letters
When the customer "Acme" is renamed "Acme Corp"
Then the customer is "Acme Corp"
And the order links to "Acme Corp"
```
