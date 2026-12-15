## ADDED Requirements

### Requirement: An app sets how its table's list is ordered and whether it keeps history

An app SHALL be able to declare, for each of its tables, the column its list
is sorted by, the order (first to last or last to first), and whether the
table keeps a history of changes. Installing the app SHALL apply them; a new
version SHALL change them only through a step its upgrade preview lists.

#### Scenario: A declared order and history apply on install

```gherkin
Given an app that declares its visits are listed by visit date, oldest first, and keep no history
When the user installs it
Then the visit list shows the oldest visit first
And editing a visit records no history
```

#### Scenario: A new version changes the order

```gherkin
Given an installed app whose visits are listed newest first
When the user previews a version that lists them oldest first
Then the preview lists the change of order
And once the upgrade is applied, the visit list shows the oldest visit first
```

### Requirement: An app's link to another app's table can be optional

An app SHALL be able to mark a link to another app's table as optional. The
app SHALL install without that table, and the column SHALL hold plain values
until the table exists; then it SHALL become a link.

#### Normative details for the whole requirement

- The link SHALL be made after any install or upgrade once the table exists
  and each value in the column names one of its rows. While a value names no
  row, the column SHALL stay plain, the activity log SHALL say how many values
  name no row, and the next install or upgrade SHALL try again.
- An optional link to a table that already exists SHALL be a link from the
  start.

#### Scenario: An app installs without the app it links to

```gherkin
Given an app whose visits name a store, linked optionally to another app's stores
When the user installs it without the stores app
Then the install succeeds
And a visit's store is saved as plain text
```

#### Scenario: The link appears with the other app

```gherkin
Given the visits app installed without the stores app
When the user installs the stores app
Then a visit's store is a link to one of its stores
```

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
- The order of the Table's list and whether it keeps history are the
  exception: when the app declares them, they SHALL take the app's value, and
  the difference SHALL still be listed.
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
And the activity log says the order was different here
```

#### Scenario: Another app's Table is refused

- **WHEN** an app declares Site and Site already belongs to another app
- **THEN** the install is refused, saying Site belongs to that app
- **AND** nothing of the app is left behind

#### Scenario: Deploying again changes nothing

- **WHEN** a deploy that adopted Site runs a second time
- **THEN** it reports the app already installed and Site is unchanged
