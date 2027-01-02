# Trusted Runtime Apps

## Purpose

An app such as Tickets is built and delivered on its own, separately from
Featherbase itself. Installing it, opening it, upgrading it, and turning it
off keeps its data safe, keeps it out of every other app's way, and never
requires rebuilding Featherbase. Featherbase only installs apps that have
been reviewed and trusted beforehand — it does not sandbox untrusted code.

## Requirements

### Requirement: Install and open an app

Installing an app SHALL make it available to install once, and only to the
people the admin allows. An app that isn't installed, or that nobody has
access to, SHALL NOT appear in anyone's app catalog.

#### Scenario: Only the accessible apps show up

- **WHEN** an admin installs an app and gives a colleague access to it
- **THEN** the colleague sees the app in their app catalog and can open it
- **AND** someone without access does not see it there

### Requirement: Disabling keeps the data safe

Disabling an app SHALL immediately stop anyone from opening it or writing to
it, including a browser tab that was already open, while leaving every row
it holds untouched.

#### Scenario: A stale tab can't sneak a write through

- **WHEN** an admin disables an app while a colleague still has it open, and
  that colleague tries to save a change
- **THEN** the save is refused
- **AND** every row the app held before is still there afterward

#### Scenario: A turned-off app can't be opened

- **WHEN** an admin turns an app off and a colleague then opens its address
- **THEN** they are told it is unavailable and that its data is kept
- **AND** the app is no longer in their app catalog

### Requirement: Re-enabling needs the app's code in place

Turning a disabled app back on SHALL require its code to still be present.
If it's missing, the app SHALL stay unavailable — never active without it —
and its data SHALL stay intact and untouched until it's restored.

#### Scenario: Code goes missing and comes back

- **WHEN** an app's code is unavailable during a restart and is restored on
  the next one
- **THEN** the app stays unavailable in between
- **AND** once restored, its work is exactly as it was, with nothing run twice

### Requirement: Preview an upgrade before applying it

Before upgrading an app to a new version, an admin SHALL be able to see what
that upgrade will do — the version it moves to and what it changes — without
changing anything yet. Upgrading SHALL only proceed against that exact
reviewed preview; if anything about the app changed underneath since the
preview was taken, the upgrade SHALL be refused and ask for a fresh preview.

#### Scenario: A changed target asks for a new preview

- **WHEN** an admin previews an upgrade and the app's delivered code changes
  before they apply it
- **THEN** applying the old preview is refused
- **AND** the admin is asked to preview again

### Requirement: An upgrade keeps what it does not remove, and needs turning on afterward

Upgrading an app SHALL keep every existing row and its id exactly as it was,
except what the new version explicitly declares it removes. Once an upgrade is
applied, the app SHALL be unavailable to everyone — not still running on its
previous version — until the admin explicitly activates the new one.

#### Scenario: Existing rows survive, extra fields start empty

- **WHEN** an app is upgraded to a version that adds an optional description
  to one of its tables
- **THEN** every existing row of that table keeps its data
- **AND** the new description starts empty until someone fills it in

#### Scenario: Turning it on is a separate, explicit step

- **WHEN** an admin applies a reviewed upgrade
- **THEN** the app is unavailable to everyone until the admin separately
  activates the new version

### Requirement: A failed upgrade leaves the app exactly as it was

If an upgrade fails partway through, SHALL leave the app on its previous
version, fully working, with nothing partially changed.

#### Scenario: A broken migration changes nothing

- **WHEN** one step of an upgrade fails after an earlier step already ran
- **THEN** neither step's change is kept
- **AND** the app keeps running on its old version as if the upgrade had
  never been attempted

### Requirement: An app's tables belong only to it

Two apps SHALL be able to use the very same name for one of their own tables
without ever colliding, even if a row in each happens to share the same id.
Each table an app declares SHALL belong to that app alone.

#### Scenario: Same name, same id, no mix-up

- **WHEN** two different installed apps each keep a table they both happen
  to call "Task," and a row with the same id exists in both
- **THEN** opening one never shows the other's data

### Requirement: Dashboards reach an app's data only while it is on

While an installed app is on, a dashboard number card or chart SHALL be able to count its data, showing only what the person's own permissions let them read. While the app is off or unavailable, its data SHALL NOT be counted or charted at all, and it stays stored for when the app is turned back on.

#### Scenario: Count an app's data on a dashboard

- **WHEN** a member who can read an app's tasks adds a card counting them while the app is on
- **THEN** the card shows how many tasks there are, and a member who can't read those tasks is refused

#### Scenario: A turned-off app's data is kept out of dashboards

- **WHEN** an administrator turns the app off and someone opens that card or a chart of the same tasks
- **THEN** it's refused, and the tasks themselves are kept

### Requirement: Featherbase and every app keep one working address

An older link to a Featherbase screen SHALL still work, redirecting to its
current address and keeping the rest of what was being looked at intact.

#### Scenario: An old link still gets you there

- **WHEN** someone opens a Featherbase admin link saved from before its
  addresses changed
- **THEN** it lands on the same screen at the current address, showing the
  same thing that link pointed to

### Requirement: A row with retained activity or an outdated view resists deletion

A row in an installed app's table SHALL NOT be deleted while it has a
comment, a recorded edit, an attached file or an active share, or when the
delete was made against an out-of-date view of it.

#### Scenario: A commented row resists deletion

- **WHEN** someone tries to delete a task that has a comment on it
- **THEN** the deletion is refused
- **AND** the task and its comment are both still there afterward

#### Scenario: An outdated view can't delete a row that has since changed

- **WHEN** someone tries to delete a row using a copy of it they loaded
  before someone else changed it
- **THEN** the deletion is refused

### Requirement: explicit_runtime_policy_upgrade

App discovery SHALL validate read/action policy and required callback
declarations as immutable artifact contents.

#### Normative details for the whole requirement

Missing policies SHALL NOT become
implicit unscoped grants. The host SHALL recognize exact historical version-1
artifacts for predecessor verification and reviewed upgrade planning without
executing undeclared actions. Install/restart SHALL expose their policy-upgrade
diagnostic while preserving data and unaffected contributions. Adding explicit
policies SHALL require a new app version and ordinary preview, upgrade and
activation; stored artifacts SHALL NOT be rewritten or automatically upgraded.
Pending/obsolete clients SHALL retain existing fail-closed identity behavior.

#### Scenario: historical_artifact_is_not_relabelled
- **WHEN** a policy is inserted into an installed artifact without a new version
- **THEN** identity verification rejects it rather than trusting edited code

#### Scenario: policy_restart_is_fail_closed
- **WHEN** a required scope resolver/product authorizer is absent across restart
- **THEN** the protected contribution remains unavailable with a diagnostic
- **AND** restoring the exact artifact restores one registration, not duplicate gates

### Requirement: A failed installation leaves nothing behind

If installing an app fails, Featherbase SHALL leave nothing of it behind — no
tables, no access and no place in anyone's app catalog — so the admin can fix
the cause and install it again.

#### Scenario: An app with a broken access rule installs nothing

- **WHEN** an admin installs an app whose access rule names a role that
  doesn't exist
- **THEN** the installation is refused
- **AND** none of the app's tables exist and it is in no one's app catalog

### Requirement: An app can't take a name Featherbase uses itself

Featherbase SHALL refuse to offer an app whose name it already uses for its
own addresses, such as "featherbase" or "api", so an app can never stand in
front of Featherbase's own screens.

#### Scenario: A reserved name is refused

- **WHEN** an app is delivered under the name "api"
- **THEN** Featherbase does not offer it for installation and says the name
  is reserved

### Requirement: Only administrators manage apps

Installing, turning off, upgrading and inspecting installed apps SHALL be open
only to administrators. An ordinary member sees only the apps they may open.

#### Scenario: A member can't turn an app off

- **WHEN** an ordinary member tries to turn an app off or preview an upgrade
  of it
- **THEN** it is refused
- **AND** the app stays on

### Requirement: Access an app grants lasts only while it is on

Access an app gives people to shared Featherbase information, such as reading
comments, SHALL apply only while that app is on. Turning the app off SHALL
withdraw that access, unless another app that is still on grants the same.

#### Scenario: Turning off the only app that grants it

- **WHEN** an app is the only app letting members read comments and an admin
  turns it off
- **THEN** members can no longer read comments
- **AND** turning the app back on gives that access back

### Requirement: Changing an app waits for work already under way

Turning an app off, or applying its upgrade, SHALL wait for saves already under
way in that app — including the follow-up work they trigger — to finish.
Anything that starts afterward SHALL see the change.

#### Scenario: Turning an app off during a save

- **WHEN** an admin turns an app off while a save and its follow-up work are
  still running
- **THEN** turning off waits until both finish, and what they saved is kept
- **AND** a save started afterward is refused

### Requirement: An open app from before an upgrade is asked to reload

Once an app's new version is active, a screen still running the previous
version SHALL be refused when it reads or saves, and told to reload, rather
than working against data shaped for the new version.

#### Scenario: A stale tab after an upgrade

- **WHEN** a colleague still has the previous version of an app open after an
  admin upgrades and activates it, and they save a change
- **THEN** the save is refused and they are asked to reload the app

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

### Requirement: A turned-off app stays off through an upgrade

Upgrading an app that is turned off SHALL leave it off once the new version is
activated; the admin turns it back on separately.

#### Scenario: Upgrading a turned-off app

- **WHEN** an admin upgrades and activates an app that was turned off
- **THEN** it stays off until the admin turns it on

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

### Requirement: An upgrade can reshape the app's own tables

A new version of an app SHALL be able to add and remove its tables, add a
column of any kind, change a column's label, description (the line a form
shows under it), choices, default, whether it is required, unique or hidden,
rename a column or a table, and remove a column.

#### Normative details for the whole requirement

Changing a label or a
description SHALL change only what people read. A rename SHALL keep the rows,
their history, the links to them and who may see them. An upgrade SHALL change
only the app's own tables, never Featherbase's or the instance's.

#### Scenario: A renamed table keeps its rows and history

- **WHEN** an app's new version renames its Note table to Memo, and two notes
  with a comment on one of them exist
- **THEN** after the upgrade both rows are in Memo
- **AND** the comment still belongs to its row

#### Scenario: A table that decides people's scope stays guarded

- **WHEN** an app renames a table whose rows decide which places people cover
- **THEN** the renamed table still decides scope
- **AND** only a System Manager can still change its rows

#### Scenario: A corrected description reaches every form

- **WHEN** an app's new version corrects a column's description from
  "material group" to "subcategory"
- **THEN** the upgrade's preview says it removes nothing
- **AND** after the upgrade the form shows "subcategory" under that column

### Requirement: A change of kind keeps every value

An upgrade SHALL change a column's kind only where every stored value carries
over, such as whole numbers to decimals or a date to a date and time. A text
column SHALL become a link to a table only when every value on the instance
names a row of that table, and a link SHALL always become text. Any other
change of kind SHALL be refused: the app adds a new column, copies the data and
then removes the old one.

#### Scenario: Whole numbers become decimals

- **WHEN** an upgrade changes a quantity column from whole numbers to decimals
- **THEN** every quantity keeps its value

#### Scenario: A change that would lose values is refused

- **WHEN** a new version changes a number column into a date column
- **THEN** that version is refused before anything runs

#### Scenario: Codes become links when every code has a row

- **WHEN** an upgrade turns a plant's state code column into a link to State,
  and one plant holds a code State doesn't have
- **THEN** the upgrade is refused on that instance, naming the code, and
  nothing changes

### Requirement: Removing data is declared and counted first

A step that removes data — a table, a column, or values outside a column's new
choices — SHALL be declared as removing data in the app's version; an
undeclared one SHALL be refused. Before it runs, the upgrade's preview, the
release check and a rehearsal on a copy of the instance SHALL each say how many
rows or values that instance would lose, without ever showing the values.

#### Scenario: The preview counts what will go

- **WHEN** an admin previews an upgrade that removes a legacy code column held
  by two items, and a table of two notes
- **THEN** the preview says the upgrade removes 2 values and 2 rows
- **AND** nothing is removed until the admin applies it

#### Scenario: An undeclared narrowing is refused

- **WHEN** an upgrade narrows a column's choices while a row still uses a
  choice it drops, and the step is not declared as removing data
- **THEN** the preview refuses the upgrade and says how many values it would
  clear

### Requirement: Installing fresh and upgrading give the same tables

Installing a version of an app directly and upgrading to it from an earlier
version, one version at a time, SHALL give exactly the same tables, columns,
rules and access.

#### Normative details for the whole requirement

A Table the app took over from the instance is the one exception: it SHALL
also keep the columns and property values the instance gave it that the app
does not declare or declares differently, listed as differences. Every other
column, rule and access is the same by either route.

#### Scenario: Two routes, one result

- **WHEN** one instance installs version 0.3.0 of an app and another installs
  0.1.0 and upgrades to 0.2.0 and then 0.3.0
- **THEN** both have the same tables, columns, rules and access

#### Scenario: An adopted Table keeps what the instance added

- **WHEN** one instance installs an app that declares Site with nothing there
  before, and another installs it over a hand-made Site with an extra column
  "region"
- **THEN** both Site Tables have every column the app declares
- **AND** only the second also has "region", listed as the instance's own

### Requirement: A new table arrives with the access its version declares

A table an upgrade adds SHALL arrive with exactly the access its new version
declares for it, listed in the preview.

#### Scenario: A new supplier table is readable by the clerks

- **WHEN** an upgrade adds a Supplier table that its version lets clerks read
- **THEN** the preview lists that access
- **AND** after the upgrade clerks can read suppliers

### Requirement: Platform storage is explicit
Featherbase-owned relations and functions SHALL live in PostgreSQL schema
`featherbase`.

#### Normative details for the whole requirement

A fresh install SHALL create them there. Core logical identities
SHALL remain compatible and unqualified; an app's prefixed logical and
physical identities SHALL remain scoped to the app. A Table an app declares by
a plain name SHALL be stored as the instance's own Tables are, under that
name. Runtime and migration paths SHALL resolve physical relations
deterministically without pooled mutable `search_path` routing.
Security-definer functions SHALL restrict name resolution and explicitly address
their dependencies.

`public.site` SHALL remain an explicitly named pre-tenant host registry. It SHALL
NOT be treated as tenant data or moved into the core schema. Site data SHALL remain
isolated in its selected site schema.

#### Scenario: A fresh install uses the platform schema
- **WHEN** a fresh database runs the production migration command
- **THEN** every Featherbase-owned object is in the platform schema, and only the
  site registry is at `public.site`

### Requirement: An app can bring its own scheduled jobs

An app SHALL be able to declare scheduled jobs, each with how often it runs by
default and what it does. Installing the app SHALL add each job to the
scheduled jobs page under the app's name, where an admin manages it like any
other scheduled job.

#### Scenario: A daily job arrives with the app

- **WHEN** the user installs an app that declares a daily job to disable
  people who have left
- **THEN** the scheduled jobs page lists that job under the app's name, set
  to run daily, and it runs without anyone starting it

### Requirement: An app's job can do only what it declares

An app's job SHALL run as itself, not as a person, and SHALL be able to do only
what the app declares for it: seeing the instance's people, disabling a person,
or emailing the System Managers. Anything else SHALL be refused and recorded,
and the job SHALL never disable an administrator.

#### Scenario: A job that disables people

- **WHEN** a job declared to disable people runs and finds a person who has
  left and a System Manager who has left
- **THEN** the person is disabled, with the job named as the one who did it,
  and the System Manager is left as they are

#### Scenario: A job tries something it did not declare

- **WHEN** a job declared only to see people tries to disable someone
- **THEN** the person stays enabled, the run is recorded as failed and is not
  retried, and the access log records the refusal

### Requirement: An app's jobs follow the app

Turning an app off SHALL stop its jobs, turning it on SHALL start them again,
and removing it SHALL remove them. An upgrade SHALL add, change or remove the
app's jobs as the new version says, once the new version is turned on, and
SHALL keep a cadence an admin chose.

#### Scenario: Turning the app off and on

- **WHEN** the user turns an app off and later back on
- **THEN** its jobs do not run while it is off, and run again once it is on

#### Scenario: An upgrade changes the jobs

- **WHEN** the new version of an app runs one job hourly instead of daily,
  adds a job, and drops another
- **THEN** the upgrade preview lists all three changes, and once the new
  version is turned on the scheduled jobs page matches it

### Requirement: A job name belongs to one owner

An app SHALL NOT take the name of a scheduled job that Featherbase or another
app already has; installing it SHALL be refused and leave nothing behind.

#### Scenario: A name already in use

- **WHEN** the user installs an app whose job would have the same name as an
  existing scheduled job
- **THEN** the install is refused, naming who has the job, and the existing
  job is unchanged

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
Given the user is a System Manager with Tickets installed
When the user inspects the destination switcher while using Tickets
Then the platform destination is named "Featherbase"
And Tickets retains its own app name
```

### Requirement: An app owns its screen under the shared top bar

An app SHALL own its address, document, state, content and styling outside shared navigation. Featherbase SHALL serve only declared client files, preserve deep paths, queries and fragments across sign-in and refresh, and never replace missing content. The shared bar SHALL include app controls, theme and account, without styling or covering app content. An app screen SHALL NOT compete with a generated Home Page; authorized administrators retain access to its data.

#### Scenario: A missing piece stays missing

```gherkin
Given the user is using Tickets
When a piece of Tickets' content cannot load
Then that piece is shown as missing
And neither Tickets' home nor Featherbase replaces it
```

#### Scenario: Signing in returns to the app that was opened

```gherkin
Given the user is signed out
When the user opens a nested Tickets address with a selected ticket and signs in
Then the same address and selected ticket survive refreshing the page
```

#### Scenario: An app can be delivered without rebuilding core

```gherkin
Given Featherbase has been built without Tickets' client files
When built Tickets is installed
Then Tickets opens with the shared navigation without rebuilding Featherbase or adding an app-specific platform route
```

### Requirement: An app's page follows the person's theme

An app's page SHALL be told which theme, light or dark, the person sees: when the page opens and whenever it
changes, without a reload. When the person has chosen to follow the device, the theme told is the device's.
Featherbase SHALL NOT restyle the app's page itself; the app decides how to follow.

#### Scenario: The app's page follows the person's choice over the device's

```gherkin
Given the user has chosen the light theme on a device set to dark
When the user opens an app's page that follows the theme
Then the app's page is light
```

#### Scenario: A theme change reaches the open app's page

```gherkin
Given the user is on an app's page that follows the theme, in the light theme
When the user switches to the dark theme in the shared bar
Then the app's page turns dark without reloading
```

### Requirement: An app knows the roles of the person it acts for
An app's actions and reads SHALL be told which roles the signed-in person holds, so an app can let a role take a
step. An app that provides people's scope SHALL be told, each time it works out a person's places, the roles that
person holds. Both SHALL be the roles Featherbase itself enforces for the person, read fresh, and an app SHALL learn
only that person's own roles, never another person's.

#### Scenario: Tickets offers a step to the holder of a role

```gherkin
Given a Data Quality Issue that Bala has marked fixed
And a person who holds the "Data Quality Verifier" role and is not involved in the ticket
When that person opens the ticket in Tickets
Then Tickets offers that person the verification
```

#### Scenario: A role taken away stops counting at once

- **WHEN** a person loses a role and then opens a page scoped by their places
- **THEN** the app working out their places is no longer told they hold it

### Requirement: An app can choose its accent colour

An **App** SHALL be able to name an **accent**, one of the colours Featherbase provides, each made readable in light and dark. The accent SHALL colour the app's buttons and selected items, on its own page and in the shared bar and navigation over it. It SHALL leave the colours that carry meaning (errors, warnings, success) and every other app unchanged. An app that names no accent keeps Featherbase's own, and an accent Featherbase does not provide is refused when the app is installed.

#### Scenario: An app's page and navigation take its accent

```gherkin
Given Tickets names the green accent
When the user opens Tickets
Then Tickets' main buttons and its selected view in the shared navigation are green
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

### Requirement: An upgrade needs only the new version

An upgrade SHALL need only the new version's files. What the installed version declared is
remembered when it is installed, so the server does not have to keep its files to move on from it.

#### Scenario: An app upgrades once its old files are gone

```gherkin
Given the user installed version 1 of an app and added a row to it
And the server now holds only version 2 of that app
When the user previews and applies the upgrade to version 2
Then the app is on version 2 and the row is still there
```

### Requirement: An app's code fix can be delivered to a running instance

The deploy pipeline, holding the instance's deploy key, SHALL be able to deliver an app's changed
code for the version installed, and the instance SHALL serve it at once, without a rebuild or a
restart. Without the key, or when the delivery changes what the app declares, it SHALL be refused
and nothing SHALL change.

#### Scenario: A delivered fix is live at once

```gherkin
Given version 1 of an app is installed and running
When the deploy pipeline delivers version 1 with its page changed
Then the app's page shows the change at once, still as version 1
```

#### Scenario: A delivery without the deploy key is refused

```gherkin
Given version 1 of an app is installed and running
When someone delivers version 1 with its page changed but without the deploy key
Then the delivery is refused and the app's page is unchanged
```

#### Scenario: A delivery that changes what the app declares is refused

```gherkin
Given version 1 of an app is installed and running
When the deploy pipeline delivers version 1 with a changed declaration
Then the delivery is refused, asks for an ordinary deploy, and the app's page is unchanged
```

### Requirement: A save rule knows the writer's roles
An app's save rule (validator) SHALL be told the roles the writer holds, read fresh for that save, so the rule can treat writers differently.

#### Scenario: The save rule sees the roles

- **WHEN** someone holding Team Report Manager saves a row of a Dash Table
- **THEN** Dash's save rule is told they hold Team Report Manager

### Requirement: The app that says who people are names their business role

The app that says who people are (`people.describe`, #1267) MAY name, for each
job, the business role it gives (#1218) as a record. A person's line SHALL
name the job's business role and store by the records' own titles, to everyone
signed in; the Person page SHALL link each only where the viewer may read it.
Featherbase SHALL wait about 300 ms for the app in search,
showing its own layer alone when the app is off, failing or late (#1345).

#### Scenario: A business role the viewer may read

- **WHEN** Dash says a person's job gives the business role Store Manager, at a store the viewer may not read
- **THEN** the person's line reads "Store Manager" at that store, and the Person page names no store

#### Scenario: A slow app

- **WHEN** the app takes longer than its time to say who people are
- **THEN** search answers without waiting, showing code and email

### Requirement: An app brings the fixed rows its code relies on
An app SHALL be able to declare fixed rows of its own tables that its pages and checks rely on, such as a list of reasons. Installing the app SHALL create them. An instance that already holds a row with the same id SHALL keep that row and give it the app's values, never a second copy.

#### Scenario: Installing brings the reasons

- **WHEN** an admin installs an app whose version declares ten reasons
- **THEN** the ten reasons are there, recorded as made by the app

#### Scenario: Reasons loaded by hand are taken over

- **WHEN** an instance holds nine of the reasons, loaded by hand, and upgrades to the version that declares ten
- **THEN** it has the ten reasons, none twice
- **AND** whatever linked to the nine still links to them

### Requirement: An upgrade keeps the app's fixed rows in step
A new version SHALL add, change and retire its fixed rows. A row it stops declaring SHALL be retired, never deleted, so whatever links to it keeps working. Rows the instance made itself SHALL be left alone.

#### Scenario: A reason the app drops is retired

- **WHEN** an upgrade stops declaring a reason that past changes name
- **THEN** the reason is retired, saying which version stopped declaring it
- **AND** the past changes still link to it

#### Scenario: A reason people added stays

- **WHEN** an upgrade runs on an instance where people added a reason of their own
- **THEN** that reason is as they left it

### Requirement: What the code relies on is changed only by the app
In a row the app declares, what its code relies on, such as a reason's direction, SHALL be read-only everywhere else, with a note that the app relies on it. Its wording and order SHALL be filled in once, when the row is made or while it has none, and SHALL then be left to people. The row SHALL NOT be removed, retired or renamed by hand. A relied-on value changed outside the app anyway SHALL be put back by the next upgrade, which records that it did.

#### Scenario: Admin rewords a reason but can't change its direction

- **WHEN** an admin opens a reason the app declares
- **THEN** its direction is read-only, with a note that the app relies on it
- **AND** the admin can rename it and write its description, and later upgrades keep those words

#### Scenario: A hand change is put back and recorded

- **WHEN** a reason's direction was changed outside the app, and the app is upgraded
- **THEN** the reason has the app's direction again
- **AND** the activity log records that the upgrade overwrote it

### Requirement: Fixed rows stay within the app and its history
An app SHALL fix rows only in its own tables, never Featherbase's, another app's, or a table that decides people's scope. A version whose fixed rows differ from the version before it without a step saying so SHALL be refused, as an undeclared column change is.

#### Scenario: Rows in another app's table are refused

- **WHEN** an app's version declares fixed rows in another app's table
- **THEN** that version is refused when it is loaded, naming the table

#### Scenario: A reason changed without a step is refused

- **WHEN** a new version changes a reason's direction but has no step that says so
- **THEN** the upgrade is refused before anything runs

### Requirement: An upgrade applies the access its version declares

An app SHALL only gain a new access rule — such as who may read or act on
one of its tables — by shipping a new version; Featherbase SHALL NOT let an
already-installed version quietly pick up a rule it didn't originally
declare. Deploying a version is its review: an upgrade SHALL apply every rule
that version adds, for any role on any table.

#### Normative details for the whole requirement

A new version MAY withdraw a rule its predecessor
declared; applying it SHALL remove only the grant that app created, and
record the withdrawal in the activity log. Every rule an upgrade adds SHALL be
listed in its preview and the deploy's log, and recorded in the activity log.

#### Scenario: An old version can't gain a new rule for free

- **WHEN** an app adds an access rule that its currently installed version
  never declared
- **THEN** using it requires installing that new version, previewed and
  turned on like any other upgrade

#### Scenario: A new version lets an existing role edit

- **WHEN** an upgrade's version lets the app's Reviewers role, which could
  only read tasks, also edit them
- **THEN** the preview lists that access, and after the upgrade reviewers can
  edit tasks
- **AND** the activity log records the access added

#### Scenario: A rule for everyone shows before it applies

```gherkin
Given an installed app whose version lets every signed-in person read its tasks
When the user previews a version that lets every signed-in person edit them
Then the preview lists that rule
And after the upgrade every signed-in person can edit the tasks
And the activity log records the rule added
```

#### Scenario: A new version can withdraw a rule

- **WHEN** an upgrade's new version no longer declares an access rule its
  installed version declared
- **THEN** the preview lists the rule as withdrawn
- **AND** applying the upgrade removes the grant the app created, and no other
- **AND** the activity log records the withdrawal

### Requirement: An admin can rename an app's table

An admin SHALL be able to rename an app's table. It stays the app's table, its rows, history, links (another app's included) and access follow it, and the access log records who renamed it. A table named with the app's prefix keeps that prefix; a plainly named table the app took over keeps a plain name.

#### Scenario: A renamed master table keeps another app's links

```gherkin
Given an app with a Site table, and another app whose visits each link to a site
When the user renames Site to Location
Then each visit still links to its site, now in Location
And the access log records that the user renamed Site to Location
```

### Requirement: Differences from what an app declares show before its upgrade

Where an instance's tables of an app no longer match what the app declares — a table renamed or deleted, a column added, renamed or removed by hand — the app's upgrade preview SHALL list each difference, and so SHALL the message of a preview that is refused.

#### Scenario: A renamed table shows in the next preview

```gherkin
Given the user renamed an app's Task table to Job
When the user previews the app's next version
Then the preview says the app's Task table is missing
And it says Job is a table the app does not declare
```

### Requirement: An upgrade can give a job new access, and says so

An upgrade SHALL let an app's job gain the access its new version declares. The preview SHALL list each gain, and the activity log SHALL record it when the upgrade is applied.

#### Scenario: A job's new right to disable people is listed

```gherkin
Given an installed app whose job may only see people
When the user previews a version that lets the job disable people
Then the preview lists the job gaining the right to disable people
And once the upgrade is applied, the activity log records the gain
```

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

### Requirement: Other apps keep reading a Table an app takes over

When an app takes over a plainly named Table, every other installed app that
read it SHALL read it as before: the same read SHALL give the same answer.
Ownership SHALL never decide whether another app may read a Table; the
instance's `linked_tables` setting and the reading app's declaration do.

#### Normative details for the whole requirement

- A base-Table read of a linked Table SHALL be answered the same before and
  after another app takes it over.
- A scope provider SHALL read, unmarked, a Table it names as read unmarked
  whoever owns it, except one of its own app's Tables, which must carry the
  decides-scope mark.
- Before an install, the app's catalog entry SHALL name, for each Table it
  would take over, the installed apps that read that Table (as a linked base
  Table or from their scope provider).

#### Scenario: A base-Table read answers the same after another app takes the Table over

```gherkin
Given a hand-made Placement Table with one row, which an installed app reads as a linked base Table
When another app that declares Placement is installed and takes it over
Then the first app's read returns the same row as before
```

#### Scenario: A scope provider's unmarked Table stays available after another app takes it over

```gherkin
Given a scope provider that names a hand-made Table as read unmarked
When another app takes that Table over
Then the Table is still available to the provider and the person's scope is the same as before
```

#### Scenario: The preview names the apps that read a Table it would take over

```gherkin
Given an installed app that reads Placement as a linked base Table
When the catalog lists an app not yet installed that declares Placement
Then that app's catalog entry shows Placement as taken over and names the installed app that reads it
```

### Requirement: What an app names is decided by permissions, not by who made it

An app SHALL be able to name any role, page or stored Table of the instance, not
only its own, wherever a person's permissions then decide what happens. Only the
walls that stop two apps breaking each other on install or upgrade remain (ADR 0037).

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

### Requirement: An app's page shows a record's tags as the Admin does

An app's page SHALL be able to show a record's tags with the platform's own component, and declare nothing to do it. The tags it shows and the changes made there SHALL be the same as in the Admin, for any app's Table. A change is offered only where the Table offers tags and the server would take it from this person. Its reads and changes name the version of every app the page was loaded with, so a page from before an upgrade is asked to reload.

#### Scenario: A record's tags are the same on an app's page and in the Admin

```gherkin
Given a Task of the app "other", whose Table offers tags
When the Task is tagged "cold" on the app's page
Then the Admin's form for the Task shows the tag "cold"
When the Task is tagged "fragile" in the Admin
Then the app's page shows "cold" and "fragile"
```

#### Scenario: Meena tags her visits as she goes through them

Proven in a real browser, on the app's own page, by the tour `apps/web/tours/tags.tour.ts`.

- **WHEN** Meena tags one visit "customer visit" and "urgent", is offered both on the next and picks "urgent", adds a new tag on a third, and goes back to the first and removes "urgent"
- **THEN** the first visit has only "customer visit", and the second is still "urgent"

### Requirement: Remove an app that is switched off

A System Manager SHALL be able to remove an app that is switched off, even when its code is no longer there. Everything the app created goes with it, for good.

#### Scenario: An app whose code is gone is removed

```gherkin
Given the user is a System Manager with an app that is switched off
And its Table holds two rows, one with a comment and a file
And the app's code is no longer delivered
When the user removes the app, typing its name
Then the app, its Table, its rows, the comment and the file are gone
And the access log says who removed it and how many rows its Table held
```

#### Scenario: An app that is on is not removed

```gherkin
Given the user is a System Manager with an app that is switched on
When the user asks to remove the app
Then the user is told to switch it off first
```

#### Scenario: Installing it again starts clean

```gherkin
Given the user has removed an app whose rows were numbered 1 and 2
When the user installs the app again and adds a row
Then the row is numbered 1
And nothing from before the removal is there
```

### Requirement: See what a removal does first

Before removing an app, a System Manager SHALL see what goes, what stays and what stands in the way, with nothing changed. A removal SHALL only follow the exact preview it was confirmed against.

#### Scenario: A row added after the preview asks for a new one

```gherkin
Given the user has previewed the removal of an app that is switched off
And one of its rows has changed since
When the user confirms that preview
Then the removal is refused and asks for a new preview
And every row is still there
```

### Requirement: A removal is refused while something depends on the app

Featherbase SHALL refuse to remove an app while another app's Table, or one made by hand, links to one of its Tables, or a view stands on one. The refusal names each of them.

#### Scenario: Another app links to it

```gherkin
Given the Visits app links to the Stores app's Table
And the Stores app is switched off
When the user previews the removal of the Stores app
Then the preview names the Visits app's link as what stands in the way
And removing the Stores app is refused
```

### Requirement: A removal takes only what the app created

A Table the app took over, and a role another app also uses, SHALL stay. So does every record of another app, even one that pointed at a removed row. Such a Table SHALL stay in the section of the sidebar that the app moved it into, and the preview says which.

#### Scenario: A Table it took over is an ordinary Table again

```gherkin
Given the Places app took over the Table "Site", with three rows made before it
And the Places app is switched off
When the user removes the Places app
Then "Site" still has its three rows
And the user can add a fourth
```

#### Scenario: A renamed app leaves the old one behind

```gherkin
Given an app was renamed, so the old one and the new one are both installed
And both use the role "Asset Reader"
When the user removes the old app
Then the new app's Table and its rows are untouched
And people who hold "Asset Reader" can still read them
```

### Requirement: An app that is off stops only itself

While an app is switched off, or can't run on this server, other apps' records that link to its
records SHALL still open and save with those links as they are, and their nested rows SHALL still
be listed. Its own records SHALL stay closed, and nothing they may point at SHALL be deleted. A
link to records the app keeps private is outside this promise.

#### Scenario: Another app's order still opens and saves

```gherkin
Given an order of the app "Shop" that links to a place of the app "Depot"
And the app "Depot" is switched off
When the user opens the order and changes its title
Then the order has the new title
And it still links to the same place
```

#### Scenario: A new link to a place waits for the app

```gherkin
Given an order of the app "Shop" that links to no place
And the app "Depot" is switched off
When the user links the order to a place of "Depot"
Then the save is refused
```

#### Scenario: Nested rows of the other app are still listed

```gherkin
Given the orders of "Shop" and the trips of "Depot" both hold packing lines
And the app "Depot" is switched off
When the user lists the packing lines
Then the lines of the orders are listed
And the lines of the trips are not
```

#### Scenario: An order a trip points at is kept

```gherkin
Given a trip of the app "Depot" that links to an order of the app "Shop"
And the app "Depot" is switched off
When the user deletes the order, for good or not
Then the delete is refused
And the order is still there
```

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

### Requirement: An app can ask whether email leaves the site

Featherbase SHALL tell an app's reads, actions and jobs whether an email sent now leaves the site for a real inbox, so
that no page of the app says a person was told by email when nobody was (#1829).

#### Scenario: A site without a mail server

- **WHEN** an app asks whether email leaves a site that has no mail server
- **THEN** the answer is no

#### Scenario: A site with a mail server

- **WHEN** an app asks the same on a site with a mail server connected
- **THEN** the answer is yes

### Requirement: An app can ask whether one person is reached by email

Featherbase SHALL tell an app's reads and actions whether an email sent now would reach one person: the site sends
email, and the person is enabled and has an address. The answer SHALL be only yes or no, never the address or the
reason (#1829).

#### Scenario: A person who can be reached

- **WHEN** an app asks about an enabled person with an address, on a site with a mail server
- **THEN** the answer is yes

#### Scenario: A person who cannot be reached

- **WHEN** the person has no address, is disabled or is unknown, or the site has no mail server
- **THEN** the answer is no, and the app is not told which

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

## Deferred

Marketplace discovery, code signing, isolating untrusted code, running more
than one server at once, and letting an app remember its own settings are not
built yet.
