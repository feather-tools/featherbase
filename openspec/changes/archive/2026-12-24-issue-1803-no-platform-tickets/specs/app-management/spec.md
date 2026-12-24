# App management

## MODIFIED Requirements

### Requirement: Inspect apps before choosing them

A System Manager SHALL be able to inspect the apps available on the server,
what each adds and may access, and the setup it needs before installing it.

#### Scenario: An available app is not installed until chosen

```gherkin
Given the user is a System Manager on an instance with no installed apps
And Repairs is available on the server
When the user inspects Repairs
Then the user sees its version, required platform version, additions, permissions and setup requirements
And Repairs is identified as not installed
```

#### Scenario: A client app can be inspected without being installed

```gherkin
Given the user is a System Manager on an instance with no installed apps
And the checkout includes Repairs and the client app Dash, both unbuilt
When the user inspects the available apps
Then both Repairs and Dash can be inspected
And the user can tell that each app needs preparation before installation
And neither app is installed automatically
And test fixtures are not offered as user apps
```

#### Scenario: Choosing an app reveals its details

```gherkin
Given the user is a System Manager viewing the available app list
When the user chooses Repairs from the list
Then Repairs' declarations and installation state are shown alongside the list
And the applicable preparation or installation action is clear
```

#### Scenario: No additional apps are available

```gherkin
Given the user is a System Manager on an instance with no available apps
When the user inspects the available apps
Then the user is told how an operator makes a trusted app available
```

### Requirement: Install a chosen app

A System Manager SHALL be able to explicitly install an available app and see
the result, including any setup still needed before it can be used.

#### Scenario: An app is installed by choice

```gherkin
Given the user is a System Manager on an instance with no installed apps
And Repairs is available on the server
When the user chooses to install Repairs
Then Repairs is identified as installed
And the user can reach its instance configuration
```

#### Scenario: A source-only app is prepared by explicit choice

```gherkin
Given the user is a System Manager viewing an unbuilt Repairs app
When the user explicitly chooses to prepare and install Repairs
Then preparation progress is shown and Repairs is installed only after preparation succeeds
```

#### Scenario: Failed preparation leaves an app uninstalled

```gherkin
Given the user is a System Manager viewing a Repairs app that cannot be built
When the user explicitly chooses to prepare and install Repairs
Then Repairs remains uninstalled and the failure explains what to do next
```

#### Scenario: A colleague cannot install an app

```gherkin
Given the user is a colleague without System Manager access
And Repairs is available on the server
When the user tries to install Repairs
Then the user is refused
And Repairs remains uninstalled
```
