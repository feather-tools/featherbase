# Trusted Runtime Apps

## ADDED Requirements

### Requirement: An app says what its actions and reads do

An app MAY say, for each thing it lets people do or read, what it does, what it needs, and whether it destroys something, so that an agent working for the user can use it. The app's own rules SHALL still decide each call. What an app does not describe SHALL still be offered, by name. Only an action can be marked as destroying something.

#### Scenario: An action its app does not describe is still offered

```gherkin
Given the user can use the app "Reception"
And Reception does not describe reopening a request
When the agent asks what the user's apps let it do
Then reopening a request is listed by name, as not described by its app
```

#### Scenario: A read marked as destroying something is refused

- **WHEN** an app's declaration marks one of its reads as destroying something
- **THEN** the app is refused, and the reason says only an action can be marked so
