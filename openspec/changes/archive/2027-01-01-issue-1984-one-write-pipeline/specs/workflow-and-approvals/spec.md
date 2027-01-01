# Workflow and Approvals

## ADDED Requirements

### Requirement: A workflow action is a save like any other

When a workflow action moves a row, the Table's own checks SHALL run as on any save: a script attached to the Table, and an app's rules. A check that refuses SHALL leave the row in the state it was in.

#### Scenario: A script refuses the approval

```gherkin
Given an expense claim with no amount, waiting for approval
And a script on expense claims that refuses an approved claim with no amount
When an approver approves the claim
Then the approval is refused with the script's message
And the claim is still waiting for approval
```

#### Scenario: A claim with an amount is approved

```gherkin
Given an expense claim for 200, waiting for approval
And a script on expense claims that refuses an approved claim with no amount
When an approver approves the claim
Then the claim is approved
```
