# External Data Sources

## REMOVED Requirements

### Requirement: Find a source and its databases from the sidebar

**Reason**: The Admin sidebar is for moving around; the data sources moved to the Settings page (#1623).
**Migration**: "Find a source and its databases from Settings" below.

## ADDED Requirements

### Requirement: Find a source and its databases from Settings

The Settings page SHALL list each data source under Data Sources (#1623) and, under it, the databases it
reads, and choosing a database opens it in the browser.

#### Scenario: The source and its two databases are listed

```gherkin
Given a MotherDuck source reading the databases "sales" and "stock"
When the user opens Settings
Then it shows the source with "sales" and "stock" under it
```
