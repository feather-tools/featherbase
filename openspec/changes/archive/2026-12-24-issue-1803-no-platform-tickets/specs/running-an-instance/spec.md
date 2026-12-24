# Running an instance

## MODIFIED Requirements

### Requirement: Start with only the platform

Starting a new instance without choosing any apps SHALL provide only
Featherbase. Example apps, client apps and test apps SHALL require an explicit choice.

#### Scenario: A fresh checkout opens only Featherbase

```gherkin
Given the user has a fresh checkout and an empty development instance
When the user starts Featherbase without choosing an instance or any apps
Then the user can sign in to Featherbase
And no example app, client app or test app is installed
And no client app or test app was built by the startup command
```

#### Scenario: Starting again keeps a chosen app

```gherkin
Given the user has explicitly installed Repairs on a development instance
When the user starts Featherbase again without choosing an instance or any apps
Then Repairs and its existing repairs are still installed
```
