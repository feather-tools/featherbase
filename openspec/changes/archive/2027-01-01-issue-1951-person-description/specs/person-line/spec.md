# Person Line

## ADDED Requirements

### Requirement: A person may carry a line about who they are

A Person MAY have a Description: a line or two, in plain words, about who they are. It SHALL read under their name on their own record, and SHALL NOT be part of how they read where a person is chosen or listed. It SHALL give no access.

#### Scenario: The managing director's brother

```gherkin
Given Ravi Kumar, who is not on the staff list
When a System Manager writes "Brother of the managing director; based in the Kochi office" as his Description and saves
Then his record reads that line under his name
And someone looking for "ravi" still reads "Ravi Kumar · External"
And he may do nothing he could not do before
```
