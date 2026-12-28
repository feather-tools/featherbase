# App Roles From The Org Chart

## ADDED Requirements

### Requirement: Working out the roles stays quick as the company grows
A run SHALL read the org chart for many people together, so a company of thousands does not hold up other background work. Each person SHALL get the same places, for the same reasons, as when they are looked up alone.

#### Scenario: Three hundred people, twelve with a place

```gherkin
Given 300 made-up people, of whom 12 have a place on the org chart
When the rule runs
Then those 12 hold "Chart Reader", each with the places they have when looked up alone
And the org chart was read for many people at a time
```
