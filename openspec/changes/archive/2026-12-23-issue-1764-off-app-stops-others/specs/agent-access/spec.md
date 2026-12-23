# Agent Access

## MODIFIED Requirements

### Requirement: See the Tables the user can read

The agent SHALL be able to list the Tables the user can read, and only those. The Tables of an app
that is switched off, or that can't run on this server, SHALL be left out, and every other Table
SHALL still be listed.

#### Scenario: A Table the user cannot read is not listed

```gherkin
Given the user can read "Customer" but not "Payroll"
When the agent asks which Tables it can work with
Then "Customer" is listed
And "Payroll" is not
```

#### Scenario: An app that is switched off leaves the other Tables listed

```gherkin
Given the user can read "Order" of the app "Shop" and "Place" of the app "Depot"
And the app "Depot" is switched off
When the agent asks which Tables it can work with
Then "Order" is listed
And "Place" is not
```

#### Scenario: An app that can't run leaves the other Tables listed

```gherkin
Given the user can read "Order" of the app "Shop" and "Place" of the app "Depot"
And the app "Depot" is on, but this server does not have its code
When the agent asks which Tables it can work with
Then "Order" is listed
And "Place" is not
```
