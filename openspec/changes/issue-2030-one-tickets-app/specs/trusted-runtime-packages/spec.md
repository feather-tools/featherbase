# Trusted runtime packages

## MODIFIED Requirements

### Requirement: An upgrade never goes backward or rewrites its history

Featherbase SHALL refuse an upgrade to the version already installed or an
older one, and SHALL refuse a new version that describes an upgrade step
already applied differently from how it was applied.

#### Scenario: A downgrade is refused

- **WHEN** an admin previews moving an app to an older version, or to the
  version already installed
- **THEN** the preview is refused and nothing changes

#### Scenario: Rewritten history is refused

- **WHEN** a new version describes an already-applied upgrade step
  differently
- **THEN** its preview is refused

## ADDED Requirements

### Requirement: Copies of an app can become one app again

Where copies of an app took different upgrade steps to the same version, the one app that replaces them MAY name those steps. An instance that took exactly the named steps SHALL upgrade and keep its data. One whose steps differ in any way SHALL be refused, and nothing changes.

#### Scenario: A copy's steps are named by the one app

```gherkin
Given an instance whose app reached its version by steps of its own copy
And the one app names those steps for that version
When the one app is deployed to the instance
Then only the steps after that version run
And the instance's rows are kept
```

#### Scenario: A copy's steps are not all named

```gherkin
Given an instance whose app reached its version by steps of its own copy
And the one app names all but one of those steps
When the one app is deployed to the instance
Then the deploy is refused before anything changes
```
