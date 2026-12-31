## ADDED Requirements

### Requirement: Saving a person does not wait for the waiting list

Saving a person SHALL finish as soon as the person is saved. Who is waiting for access SHALL be worked out again
afterwards, by itself, and a failure to do so SHALL never show as a failed save.

#### Scenario: A new person opens while the waiting list is still being worked out

```gherkin
Given one person is waiting for access, and working out who is waiting takes a long time
When a System Manager adds the person "Asha Rao"
Then Asha Rao's page opens while that is still going on
And how many are waiting is brought up to date once it is worked out
```
