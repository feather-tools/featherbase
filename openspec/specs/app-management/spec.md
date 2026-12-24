# app-management Specification

## Purpose
Administrators inspect available apps before choosing what to install, understand
the access and setup each app needs, and configure their instance without
rewriting the app's packaged declarations.

## Requirements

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

### Requirement: Configure the instance without rewriting the app

A System Manager SHALL be able to reach an installed app's editable instance
settings and role mappings, while file-managed values remain locked.
Secret requirements SHALL be shown by name and presence, never by value.

#### Scenario: A setting managed by the instance file remains locked

```gherkin
Given the user is a System Manager with Dash installed
And its linked tables setting is file-managed while its report account is editable
When the user configures Dash
Then the user can change the report account
And the linked tables setting is locked with an explanation
And the app's packaged declaration is not editable
```

#### Scenario: A required secret has not been supplied

```gherkin
Given the user is a System Manager with Dash installed
And its required warehouse secret has not been supplied by the operator
When the user inspects Dash's setup
Then the user sees the secret's name and that it is missing
And the user is directed to supply it through the host environment
And no secret value is returned to the browser
```

### Requirement: See what this instance is running

A System Manager SHALL see, on the Apps page, the commit the instance was built from, linked to it and to the changes up to it, with that commit's title and when the server started. A build that cannot tell its commit SHALL say so rather than guess. Each app SHALL show what changed in its latest versions, newest first, with each issue reference linked to that issue.

#### Scenario: Check which build an instance runs

- **WHEN** a System Manager opens the Apps page on an instance deployed from commit a1b2c3d
- **THEN** they see commit a1b2c3d linked to that commit, its title with its pull request linked, and when the server started
- **AND** a link to the changes up to that commit

#### Scenario: A build that does not know its commit

- **WHEN** the server was built without being told its commit and has no git checkout
- **THEN** the Apps page says the commit is unknown, with no link

#### Scenario: See what changed in an app

- **WHEN** a System Manager chooses an app on the Apps page
- **THEN** they see what changed in each of its versions, newest first
- **AND** each issue a change names links to that issue

#### Scenario: Others cannot see it

- **WHEN** a person who is not a System Manager asks for the Apps page's information
- **THEN** it is refused

### Requirement: A System Manager can tell an installed app is closed to them

A System Manager SHALL see, on Admin → Apps, the roles that open each installed app ("Opens for: Gift Reader"). Everyone's app switcher, a System Manager's included, SHALL list only the apps they can open. Anyone who isn't a System Manager SHALL be refused the list of closed apps. This SHALL NOT change who can open an app.

#### Scenario: A System Manager without the app's role

- **WHEN** a System Manager without the Gift Reader role opens Admin → Apps on an instance with an app installed that opens only for Gift Reader
- **THEN** that app's row says it opens for Gift Reader
- **AND** their app switcher does not list that app

#### Scenario: Someone who isn't a System Manager

- **WHEN** a person who isn't a System Manager opens the switcher
- **THEN** an app they can't open isn't listed

### Requirement: Remove a switched-off app from the Apps page

A System Manager SHALL be able to remove an installed app that is switched off from the Apps page, after seeing what goes, what stays and what changes, and typing the app's name. What stands in the way names each record that stays as a link, where the user may open it.

#### Scenario: A switched-off app is removed with its data

```gherkin
Given the user is a System Manager with an app that is switched off
And its Table holds two rows
When the user chooses Remove App on the Apps page
Then the page says two rows are deleted for good, and lists what goes and what stays
When the user types the app's name and confirms
Then the Apps page says the app was removed
And the app is no longer shown as installed
```

#### Scenario: Something stands in the way

```gherkin
Given another app links to a Table of an app that is switched off
When the user opens the page to remove that app
Then the page names the link that stands in the way
And the Table it is in is a link that opens it
And there is no way to confirm the removal
```

#### Scenario: Something changed since the page was read

```gherkin
Given the user has read what removing a switched-off app does
And one more row was added since
When the user types the app's name and confirms
Then nothing is removed
And the page says something changed, shows the new number of rows and asks for the name again
```

#### Scenario: The user leaves while the app is being removed

```gherkin
Given the user has confirmed the removal of an app and it is not finished
And the user has gone to another page
When the removal finishes
Then the user is told that the app was removed
And the user is still on the page they went to
```

#### Scenario: An app that is on can't be removed from the page

```gherkin
Given the user is a System Manager with an app that is switched on
When the user opens the page to remove that app
Then the user is told to switch it off first, with a way back to the Apps page
```
