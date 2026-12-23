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

#### Scenario: An app that is not available leaves the other Tables listed

```gherkin
Given the user can read "Customer" and a Table "Place" of the app "Depot"
And the app "Depot" is <state>
When the agent asks which Tables it can work with
Then "Customer" is listed
And "Place" is not

Examples:
| state                          |
| switched off                   |
| switched off and its code gone |
| on but its code gone           |
```
