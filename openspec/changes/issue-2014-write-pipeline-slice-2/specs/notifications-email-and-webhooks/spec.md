# Notifications, Email and Webhooks

## ADDED Requirements

### Requirement: Nothing is sent for a change that was undone

When a change to a row is one step of a larger action, what follows the change (an email a rule sends, a call to another system) SHALL wait until the whole action is saved, and SHALL NOT happen when the action fails.

#### Scenario: An approval inside a larger action that fails

```gherkin
Given an expense claim waiting for approval
And another system is called whenever an expense claim changes
When the claim is approved as one step of a larger action whose next step fails
Then the claim is still waiting for approval
And the other system is not called
```

#### Scenario: An approval inside a larger action that is saved

```gherkin
Given an expense claim waiting for approval
And another system is called whenever an expense claim changes
When the claim is approved as one step of a larger action that is saved
Then the claim is approved
And the other system is called once
```
