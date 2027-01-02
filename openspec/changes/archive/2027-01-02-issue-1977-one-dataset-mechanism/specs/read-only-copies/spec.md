# Read-only Copies

## MODIFIED Requirements

### Requirement: A load runs when someone asks
A read-only copy SHALL load on its own only on a schedule a System Manager or its app has chosen; it starts by hand. A System Manager, or a person the app lets load it, SHALL be able to check for a new run, which loads only when the warehouse names a new run, or load it now, whatever the run. A script SHALL be able to ask the same after the warehouse's build.

#### Scenario: An unchanged run loads nothing

```gherkin
Given the forecast lines copy holds run "Dec-1"
And the warehouse still names run "Dec-1" as the official run
When the user checks for a new run
Then nothing is loaded and the copy says the run is unchanged
```

#### Scenario: Loading now reloads the same run

```gherkin
Given the forecast lines copy holds run "Dec-1"
And the warehouse still names run "Dec-1" as the official run
When the user loads the copy now
Then the forecast lines show run "Dec-1" from a new load
```

#### Scenario: The warehouse's script loads the new run

```gherkin
Given the forecast lines copy holds run "Dec-1"
And the warehouse now names run "Dec-2" as the official run
When the warehouse's script asks for a check after its build
Then the forecast lines show run "Dec-2"
```

#### Scenario: A reader cannot load the copy

```gherkin
Given the forecast lines copy holds run "Dec-1"
And the user can read the forecast lines but may not load them
When the user asks to load the copy
Then the request is refused and nothing is loaded
```
