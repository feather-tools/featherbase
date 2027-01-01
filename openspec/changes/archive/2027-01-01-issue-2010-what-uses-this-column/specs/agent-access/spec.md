# Agent Access

## ADDED Requirements

### Requirement: Look before changing a column

Before it renames, changes or removes a column, the agent SHALL be able to ask what uses it, and get
the answer the user would see. Asking SHALL change nothing.

#### Scenario: What a removed city would leave behind

```gherkin
Given the user may build Tables
And the shared view "Chennai customers" filters "Customer" by city
When the agent asks what removing the city column would affect
Then the agent is told "Chennai customers" filters by it, and how many customers have a city
And "Customer" still has its city column
```
