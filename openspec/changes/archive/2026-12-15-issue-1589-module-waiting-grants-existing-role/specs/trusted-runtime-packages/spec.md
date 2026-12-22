## ADDED Requirements

### Requirement: A grant on a table that isn't there yet waits for it

An app SHALL install, and upgrade, with a grant on a table the instance doesn't
have yet, such as another app's. The grant SHALL wait, the activity log saying
so, and SHALL be applied after the first install or upgrade that brings the
table.

#### Scenario: An app installs before the tables its role reads

```gherkin
Given an app whose reviewer role may read another app's stores
When the user installs it without the stores app
Then the install succeeds
And the activity log says the reviewers' access to stores waits for that table
```

#### Scenario: A waiting grant applies when its table arrives

```gherkin
Given the reviewing app installed without the stores app
When the user installs the stores app
Then a reviewer can read stores
```

### Requirement: An upgrade can create a role, or use one the instance has
An upgrade SHALL create each role its new version declares and its installed version did not, with the access the
version declares for it, and the preview SHALL list it. Only a role new to the instance is created, never a platform
role, so the new role starts with nobody holding it. A role of that name the instance already has SHALL be used as it
is, with the access the version declares added to it: the preview SHALL say it is used, and uninstalling the app SHALL
leave it.

#### Scenario: A new reader role arrives with its access

- **WHEN** an upgrade's version declares a new Auditor role that may read the app's existing Tasks table
- **THEN** the preview lists the role and its access
- **AND** after the upgrade the role exists, held by nobody, and anyone later given it can read tasks

#### Scenario: An existing role is used, not refused

```gherkin
Given an installed app, and an Auditor role the instance already has
When the user previews a version that declares the Auditor role, who may read tasks
Then the preview says the existing Auditor role is used
And after the upgrade anyone holding the Auditor role can read tasks
```

#### Scenario: A new role can bring write access to an existing table

- **WHEN** an upgrade's version declares a new Auditor role that may edit the app's existing Tasks table
- **THEN** after the upgrade the Auditor role exists and anyone given it can edit tasks

## MODIFIED Requirements

### Requirement: An app takes over an existing Table that belongs to no app

An app SHALL be able to declare a Table by a plain name, as it stands on an
instance, such as "Site". Installing or upgrading an app that declares such a
Table, when a Table of that name already exists and belongs to no app, SHALL
make it the app's Table without changing, moving or deleting a single row.
Its links, comments, history and grants SHALL stay as they were.

#### Normative details for the whole requirement

- A column the app declares and the Table lacks SHALL be added.
- A column the Table has and the app does not declare SHALL be kept, as the
  instance's own column.
- A property the app declares (of the Table or of a column it shares with the
  Table) and the Table holds differently SHALL keep the instance's value, and
  the difference SHALL be listed. A property the app does not declare is never
  a difference.
- The Table's module, the order of its list and whether it keeps history are
  the exception: when the app declares them, they SHALL take the app's value,
  and the difference SHALL still be listed.
- A difference SHALL never refuse the install. A Table that belongs to
  another app, one of Featherbase's own Tables, or a Table of another kind (a
  view, a Settings Table, a Table read from an outside source) SHALL still be
  refused, naming the Table and why.
- Before an install, the app's catalog entry SHALL list each Table it would
  take over with its differences; an upgrade's preview SHALL do the same for
  a Table the upgrade adds. Each takeover SHALL be written to the activity
  log, and a deploy SHALL print it.
- A plainly named app Table SHALL stay readable and writable while its app is
  turned off: it is the instance's Table that the app maintains.

#### Scenario: A hand-made Site becomes the app's

- **WHEN** an instance has a hand-made Site Table with 3 rows, a column
  "region" and a link from Employee, and an app declaring Site with columns
  "site_name" and "opened_on" is installed
- **THEN** Site belongs to the app and still holds the same 3 rows
- **AND** "opened_on" is added, "region" is kept as the instance's own column,
  and the link from Employee and the grants on Site still work

#### Scenario: A different label is shown, not refused

- **WHEN** the hand-made Site column "site_name" is labelled "Site Name" and
  the app declares it as "Name"
- **THEN** the install succeeds and the column is still labelled "Site Name"
- **AND** the catalog entry before the install and the activity log after it
  both say the label differs

#### Scenario: A taken-over Site takes the app's order

```gherkin
Given a hand-made Site listed newest first
When the user installs an app that declares Site listed by name, A to Z
Then the Site list is sorted by name, A to Z
And the install lists the order as different here
```

#### Scenario: A taken-over Site moves into the app's module

```gherkin
Given a hand-made Site in the Organisation module
When the user installs an app that declares Site in its Places module
Then Site is in the Places module
And the install lists the module as different here
```

#### Scenario: Another app's Table is refused

- **WHEN** an app declares Site and Site already belongs to another app
- **THEN** the install is refused, saying Site belongs to that app
- **AND** nothing of the app is left behind

#### Scenario: Deploying again changes nothing

- **WHEN** a deploy that adopted Site runs a second time
- **THEN** it reports the app already installed and Site is unchanged

## REMOVED Requirements

### Requirement: An upgrade can create a role the instance doesn't have

**Reason**: An upgrade no longer refuses a role the instance already has; it uses it (#1589).

**Migration**: Replaced by "An upgrade can create a role, or use one the instance has".
