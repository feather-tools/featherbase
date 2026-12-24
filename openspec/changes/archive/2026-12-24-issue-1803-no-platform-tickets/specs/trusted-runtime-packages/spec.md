# Trusted runtime apps

## ADDED Requirements

### Requirement: Apps can protect stable identities and retained records

An app SHALL be able to refuse the renaming and deletion of its own Tables' rows, for everyone, the Administrator too.
The refusal SHALL come before anything changes, and SHALL give nobody a permission they did not have.

#### Scenario: Seeing a row that everyone shares does not let anyone rename it

```gherkin
Given Anjali has reported a repair that everyone sees in the list
And the user is another person without the team's role
When the user attempts to rename Anjali's repair
Then the rename is refused and the original number still opens her private report for Anjali
```

#### Scenario: Administrator cannot erase protected history

```gherkin
Given Anjali's repair has a note of what was found
When Administrator attempts to delete that note using the current revision
Then deletion is refused and the note remains, attributed, in the repair's history
```

### Requirement: An app's actions and reads know their caller's own name

An app's actions and reads SHALL be told the caller's own display name (the full name, or else `@username`), the name
the caller's session already shows them. They SHALL never be told another person's name or contact data this way, and
the caller SHALL need no permission to read Person for it.

#### Scenario: Repairs records the name of the person acting

```gherkin
Given the user is signed in as Anjali
When the user reports the repair "Freezer alarm"
Then the repairs team sees who reported it by the name Anjali's own session shows, not by her person id
```

### Requirement: An install or enable takes effect without a restart

An app installed or enabled by another process while the server runs SHALL work on its next request, with no restart,
when this server holds exactly that app. When it cannot run here, its refusals and the Apps screen SHALL state the
plain reason and what to do, and SHALL still be recorded and refuse.

#### Scenario: An app turned on by another process works at once

```gherkin
Given Repairs was turned off and then turned on again by another process while the server ran
When Anjali opens Repairs
Then Repairs answers without a restart
```

#### Scenario: A changed app under the same version says why

```gherkin
Given the installed Repairs records a different build of its version than the one this server holds
When Anjali opens Repairs
Then the refusal says its files changed under the same version and how to fix it
```

### Requirement: An administrator may let an app read named instance Tables

An administrator SHALL be able to list instance Tables in an app's declared `linked_tables` setting. That app's actions
and reads SHALL then read those Tables, and never write them, as the caller, with the caller's own permissions: what the
caller may not read SHALL read as nothing. System Tables and data sources SHALL be refused.

#### Scenario: Repairs reads a linked instance Table as the person asking

```gherkin
Given an administrator lists a Building Table that only Pat may read in Repairs' linked_tables setting
When Pat and Anjali open the form for a new repair
Then Pat's Place field offers the buildings and Anjali's offers none
```

## MODIFIED Requirements

### Requirement: The platform is named Featherbase

The platform destination SHALL be named Featherbase wherever the user switches
between the platform and installed apps.

#### Scenario: A clean instance identifies the platform

```gherkin
Given the user is a System Manager on an instance with no installed apps
When the user inspects the destination switcher
Then the platform destination is named "Featherbase"
```

#### Scenario: An installed app preserves the platform name

```gherkin
Given the user is a System Manager with Repairs installed
When the user inspects the destination switcher while using Repairs
Then the platform destination is named "Featherbase"
And Repairs retains its own app name
```

### Requirement: An app owns its screen under the shared top bar

An app SHALL own its address, document, state, content and styling outside shared navigation. Featherbase SHALL serve only declared client files, preserve deep paths, queries and fragments across sign-in and refresh, and never replace missing content. The shared bar SHALL include app controls, theme and account, without styling or covering app content. An app screen SHALL NOT compete with a generated Home Page; authorized administrators retain access to its data.

#### Scenario: A missing piece stays missing

```gherkin
Given the user is using Repairs
When a piece of Repairs' content cannot load
Then that piece is shown as missing
And neither Repairs' home nor Featherbase replaces it
```

#### Scenario: Signing in returns to the app that was opened

```gherkin
Given the user is signed out
When the user opens a nested Repairs address with a selected repair and signs in
Then the same address and selected repair survive refreshing the page
```

#### Scenario: An app can be delivered without rebuilding core

```gherkin
Given Featherbase has been built without Repairs' client files
When built Repairs is installed
Then Repairs opens with the shared navigation without rebuilding Featherbase or adding an app-specific platform route
```

### Requirement: An app knows the roles of the person it acts for
An app's actions and reads SHALL be told which roles the signed-in person holds, so an app can let a role take a
step. An app that provides people's scope SHALL be told, each time it works out a person's places, the roles that
person holds. Both SHALL be the roles Featherbase itself enforces for the person, read fresh, and an app SHALL learn
only that person's own roles, never another person's.

#### Scenario: Repairs offers a step to the holder of a role

```gherkin
Given a repair that Bala has been given and has started
And a person who holds the "Repairs Team" role and is not involved in the repair
When that person opens the repair in Repairs
Then Repairs offers that person to finish it
```

#### Scenario: A role taken away stops counting at once

- **WHEN** a person loses a role and then opens a page scoped by their places
- **THEN** the app working out their places is no longer told they hold it

### Requirement: An app can choose its accent colour

An **App** SHALL be able to name an **accent**, one of the colours Featherbase provides, each made readable in light and dark. The accent SHALL colour the app's buttons and selected items, on its own page and in the shared bar and navigation over it. It SHALL leave the colours that carry meaning (errors, warnings, success) and every other app unchanged. An app that names no accent keeps Featherbase's own, and an accent Featherbase does not provide is refused when the app is installed.

#### Scenario: An app's page and navigation take its accent

```gherkin
Given Repairs names the green accent
When the user opens Repairs
Then Repairs' main buttons and its selected view in the shared navigation are green
When the user switches to the dark theme in the shared bar
Then they are the dark theme's green
```

#### Scenario: An app that names no accent keeps Featherbase's

```gherkin
Given an app names no accent
When the user opens that app
Then the app's selected view in the shared navigation is Featherbase's own blue
```

#### Scenario: An accent Featherbase does not provide is refused

```gherkin
Given an app names an accent that Featherbase does not provide
When a System Manager installs that app
Then the installation is refused and names the accents Featherbase provides
```
