## MODIFIED Requirements

### Requirement: An app can give its staff tabs on a phone

An app MAY name the few pages of this site its staff move between, each with a
short label and one of Featherbase's icons. On a phone, Featherbase SHALL show
them as a row of tabs within thumb's reach on that app's pages, the open one
marked, and none for an app that names none or on a wider screen. An app SHALL
NOT be accepted with fewer than two tabs or more than five, a label too long to
fit, or a tab that leads to another site.

#### Scenario: A store app's tabs on a phone

- **WHEN** the user opens an app that names "Today" and "Targets" as its tabs,
  on a phone
- **THEN** both tabs show at the bottom of the screen, with the one for the page
  they are on marked, and tapping "Targets" takes them there

#### Scenario: A tab that leads outside the app is refused

- **WHEN** an administrator installs an app whose tab leads outside the app to another site (a page of this site, the Admin screens included, is fine)
- **THEN** the app is not accepted, and nothing of it is installed

## ADDED Requirements

### Requirement: What an app names is decided by permissions, not by who made it

An app SHALL be able to name any role, page or stored Table of the instance, not
only its own, wherever a person's permissions then decide what happens. Only the
walls that stop two apps breaking each other on install or upgrade remain (ADR 0030).

#### Normative details for the whole requirement

This covers the approvers and the opener of its access requests (never a platform
role), the roles for its sidebar rows, View as and Act as (two different roles), the
roles that load its datasets, a record page for a row of any Table at any page of this
site, the Tables its authorization reads dimensions and facts from, and the Tables a
job reads every row of (stored here, not Featherbase's own), the Tables a document job
reads as each owner, a notice links to, or a read notes in the Request Log.

#### Scenario: An approver role from elsewhere

- **WHEN** an app names Store Lead, a role it does not declare, as the approver of its access requests, and someone asks for access
- **THEN** the app is accepted, and the people holding Store Lead are asked

#### Scenario: A job reads another Table only as far as each owner may

- **WHEN** an app's document job reads a Table another app made, for each owner
- **THEN** an owner without a grant on that Table gets a refusal, and once granted reads it

### Requirement: An app can add visible rules to a Table that is not its own

An app SHALL be able to add a save rule (a validator) and a delete-and-rename rule
(a destructive guard) to a Table that is not its own, only by declaring each in its
`featherbase.json` `rules`, with one line saying what it checks or refuses.

#### Normative details for the whole requirement

Such rules run after the Table's own rules, ordered by app name, whatever order the
apps were installed or started in. Each refusal begins "Rule from <app title>:". While
the app is switched off its rules do not run, wherever it was switched off. The Table's
rules list (`GET /api/table_def/:name/rules`) gives them to anyone who may read the
Table, in the order they run, each marked paused while its app is off. A rule SHALL name
one Table, never `*`. Renaming the Table stops its rules from other apps: the rename
dialog names them before the rename, and the rename's answer lists them.

#### Scenario: An undeclared rule is refused

- **WHEN** an app's server module exports a validator for a Table that is not its own, and its `rules` do not declare it
- **THEN** the app is not accepted, and the refusal says to declare it in rules

#### Scenario: Two apps' rules run in a fixed order and name themselves

- **WHEN** two apps both add rules to Store, and a save breaks the first app's rule
- **THEN** the save is refused with "Rule from <that app>: …", and the rules always run in app-name order

#### Scenario: A switched-off app's rule pauses

- **WHEN** an administrator switches off one of those apps
- **THEN** its rule no longer refuses saves, and Store's rules list shows it as paused

#### Scenario: Renaming a Table names the rules that stop

- **WHEN** a System Manager opens the rename dialog of a Table two apps add rules to
- **THEN** the dialog names both apps' rules as stopping under the new name, and after the rename they no longer run

### Requirement: A Table an app took over rests while the app is off

A plainly named Table an app took over (adopted) SHALL be refused while that app is
switched off, as the app's own Tables are, and SHALL be back once it is switched on.

#### Scenario: An adopted Table while its app is off

- **WHEN** an app took over Store and an administrator switches the app off
- **THEN** reading or saving Store is refused until the app is switched back on

### Requirement: Uninstalling an app stops at another Table's link

Uninstalling an app SHALL be refused while a Table that is not the app's links to one of
the app's Tables, naming the Table and column that link, and SHALL remove nothing.

#### Scenario: A link from the instance stops an uninstall

- **WHEN** an instance Table links to one of the app's Tables and an administrator uninstalls the app
- **THEN** the uninstall is refused, naming the link, and the app and its Tables stay
