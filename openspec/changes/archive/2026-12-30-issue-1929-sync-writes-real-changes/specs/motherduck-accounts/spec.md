## ADDED Requirements

### Requirement: An account is written only when something about it changed

The sync SHALL write an account the day it is first found, and after that only when its username, email, name, roles or status in MotherDuck changed. An account that is as it was SHALL keep its Last Updated and its history, on whatever day the sync runs.

#### Scenario: A quiet day, and a day with one change

```gherkin
Given the sync read "asha_reports" and "ravi_md" on Monday
When it runs on Tuesday and MotherDuck lists both as they were
Then neither account was written, and neither has a new line in its history
But when MotherDuck gives "ravi_md" another role on Wednesday, only that account is written
```
