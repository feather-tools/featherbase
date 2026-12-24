# List View

## ADDED Requirements

### Requirement: A default can be for one page of an app

A default SHALL be able to name one page of an app that shows the Table, and SHALL then change that page only. It SHALL
be set, kept and undone as the Table's own default is.

#### Scenario: One page's default leaves the Table's own alone

```gherkin
Given the Table "Section Mapping" has compact rows as its default
When a System Manager makes a board grouped by Floor the default for the page "planner:sections"
Then that page opens as a board grouped by Floor
And the Table's own list still opens with compact rows
When the System Manager undoes the page's default
Then that page has no default
And the Table's own list still opens with compact rows
```
