# External Data Sources

## MODIFIED Requirements

### Requirement: Browsing reopens where each person left off

Opening a source's browser SHALL return each person to the database and
schema they last picked there, on every device. A link to another place
SHALL open that place and change nothing they picked.

#### Scenario: The browser opens on the last schema

```gherkin
Given the user last browsed the schema "main" of the database "stock"
When the user opens the source again
Then the browser opens on the schema "main" of "stock"
```
