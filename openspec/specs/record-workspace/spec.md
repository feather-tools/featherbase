# Record Workspace

## Purpose
A row's page keeps the user's attention on the row itself: its own work stays prominent, Table
administration and occasional operations stay out of the way, and optional collaboration shows
only where a Table turns it on.

## Requirements

### Requirement: Concentrate on the current row

The user SHALL be able to switch purposeful areas of a row without losing unfinished edits. Primary save and applicable workflow actions SHALL stay prominent; occasional record operations SHALL be grouped separately and reachable by keyboard.

#### Scenario: Unfinished work survives consulting activity

```gherkin
Given the user can edit the Plant row for Tenkasi
When the user changes its name and consults its activity before returning to work
Then the unfinished name is still present and can be saved
And the row's print and related navigation remain reachable
```

### Requirement: Distinguish row work from Table administration

The list SHALL keep creation, personal column choices, filtering and view selection compact and separate from grouped occasional operations and Table administration. Existing bulk operations SHALL be offered only while rows are selected, and clearing selection SHALL withdraw them without changing the rows.

#### Scenario: Selection reveals operations on rows, not the Table

```gherkin
Given the user manages the Plant Table containing Tenkasi
When the user selects Tenkasi in its list
Then the selection offers deletion of rows separately from deletion of the Table
And clearing the selection removes the row operations without changing Tenkasi
```

#### Scenario: Ordinary readers do not get Table administration

```gherkin
Given the user can only read the Plant row for Tenkasi
When the user consults its list views and related navigation
Then the list does not offer Table administration
And Tenkasi remains readable
```

### Requirement: Offer only authorized row operations

Existing-row controls SHALL use fresh server-derived display advice only after an authorized row read. Advice SHALL preserve each operation's ownership, scope and sharing rules, not authorize mutations. A write share SHALL NOT grant rename or delete. Collaboration SHALL use its own operation's grants, not parent-write permission; explicitly enabled tags SHALL remain reader-writable.

#### Scenario: A reader sees only available enabled collaboration

```gherkin
Given the user reads Tenkasi with collaboration enabled but no collaboration grants
When the user consults Tenkasi's available operations
Then Tenkasi is read-only without save, rename or delete operations
And assigning, uploading and composing discussion are absent
But the reader can still label Tenkasi with a tag
And selecting Tenkasi offers no unavailable bulk mutations
```

### Requirement: Collaboration is offered on every Table unless switched off

Comments, files, assigning and tags SHALL be offered on every Table, existing and new, until an administrator switches one off for a Table. A Table only the server writes, a sub-table, a view, and comments and files themselves SHALL offer tags alone, and a settings Table none, unless switched on. Switched off, a feature SHALL offer no controls and keep what is there readable. A switch grants no permission. While a record has no files or nobody assigned, each SHALL take one line.

#### Scenario: Existing collaboration remains readable when disabled

```gherkin
Given Tenkasi has an assignment, a tag, a file and a discussion
When the user opens Tenkasi with collaboration disabled
Then the existing collaboration is readable without collaboration mutation controls
And the user can still consult its audit history
```

#### Scenario: A new Table offers everything

```gherkin
Given a Plant Table with nothing switched on or off
When the user opens Tenkasi, which has nothing on it yet
Then the user can label it with a tag, comment, attach a file and assign somebody
```

### Requirement: Read discussion once alongside its history

Discussion and recorded edits SHALL remain available together chronologically in one activity area, without a duplicate discussion panel. Enabling discussion SHALL make its existing authorized composition workflow discoverable there.

#### Scenario: Discussion is not duplicated across areas

```gherkin
Given Tenkasi has a discussion and a recorded edit
When the user consults its activity
Then the discussion and edit appear together once
```

### Requirement: Navigate related rows through one contextual workspace

Related SHALL offer one searchable path selector beside the selected native list. Empty paths SHALL stay selectable and quieter. Table/Column/via paths, mandatory filters, permission-scoped counts/rows, owner breadcrumbs, full-list/peek/new navigation and unfinished Work edits SHALL retain their context and existing permissions as illustrated below.

Example names are acceptance fixtures, not shipped app schema.

#### Scenario: Distinct paths to the same Table include an empty relationship

```gherkin
Given North workshop has two readable Lab Task relationships through project and review_project
And project has two related rows while review_project has none
When the user selects review_project in Related
Then the native list shows no rows for review_project
And the single relationship selector keeps both paths available with their separate counts
```

#### Scenario: Relationship search does not change the selected row scope

```gherkin
Given review_project is selected among North workshop's two Lab Task relationships
When the user searches relationships for review
Then the selector shows one matching relationship out of two
And the selected review_project list still shows zero rows
```

#### Scenario: Record search retains the owner and selected path

```gherkin
Given North workshop has Prepare workshop and Review materials through project
And another project has Review budget through project
When the user searches North workshop's project relationship for Review
Then only Review materials is listed
And clearing record search restores only North workshop's project rows
```

#### Scenario: Work survives consulting a related path

```gherkin
Given the user can edit North workshop
When the user changes its region to Unfinished North and consults Related before returning to Work
Then Unfinished North remains present as an unsaved edit
And the saved region has not changed
```

#### Scenario: Related navigation retains context and existing capabilities

```gherkin
Given the user can read North workshop's project relationship and create related Lab Task rows
When the user consults that relationship
Then breadcrumbs identify North workshop, Related and the project path without a second Home root
And Open full list and permitted peek retain the project relationship's filters
And new related-row navigation prefills project with North workshop's row identifier
```

#### Scenario: Related navigation grants no new access

```gherkin
Given the user may read only one of two Lab Task rows related to North workshop and may not create Lab Task rows
When the user consults North workshop's project relationship
Then the relationship count and native list include only the readable row
And no related-row creation is offered
```

### Requirement: The path bar shows only for a real path

A list or row page SHALL show the path bar, with Back, Forward and Recent paths, only when the path has been to two or more places. Steps that only filter one list, or one record in its pane, are one place, named by its first step and reopened as last left. Each filter stays a step the browser's Back undoes. The bar has no Copy link. Remembered walks SHALL be offered in the sidebar's Recently Opened (#1288, #1678).

#### Scenario: A plain list

- **WHEN** a person opens a list with no related rows followed
- **THEN** no path bar shows

#### Scenario: A list that is only filtered

- **WHEN** a person adds one filter and then another to a list
- **THEN** no path bar shows, and the browser's Back removes the last filter

#### Scenario: A plain list with a remembered walk

- **WHEN** a person who took a walk signs in again and opens a list with no related rows followed
- **THEN** no path bar and no Recent paths button show, and the sidebar's Recently Opened offers the walk by its steps' names

#### Scenario: A walk reopened from Recently Opened

- **WHEN** a person opens a remembered walk from the sidebar's Recently Opened
- **THEN** the page opens at the walk's last step, and the path bar shows every place of it

#### Scenario: A walk

- **WHEN** a person follows a link to a related row, or opens a record from a list
- **THEN** the path bar shows both places

#### Scenario: Filtering the last list of a walk

- **WHEN** a person who walked to a related list filters it
- **THEN** the path bar keeps the same places, and the last one opens the list as filtered

#### Scenario: Back along the path

- **WHEN** a person presses the bar's Back to the first place
- **THEN** the bar stays, with Forward available

### Requirement: See a record's linked records on any app's page

An app's page SHALL be able to show a record's linked records as the Admin does: the records it points to, and the records that point to it, grouped by what they are, by name and counted. The app SHALL declare nothing for it.

#### Scenario: A person's visits on an app's page and in the Admin

```gherkin
Given an app whose page shows a person's linked records
And Priya leads the visits "Check the gate" and "Mend the fence"
When the user opens Priya on the app's page
Then the linked records show two visits, "Check the gate" and "Mend the fence"
And Priya's page in the Admin shows the same two visits
```

#### Scenario: A long group opens in place

```gherkin
Given twelve visits to Bayside
When the user opens Bayside on the app's page
Then ten of the twelve visits show
When the user asks for all twelve
Then all twelve visits show on the same page
```

### Requirement: Linked records tell each person only of what they may read

Linked records SHALL be named and counted for the person reading them. A record they may not read SHALL be neither named nor counted. A kind of record they may not read, or a link they may not see, SHALL not be mentioned at all.

#### Scenario: Two people see their own visits to one site

```gherkin
Given Meena may read the visits "Check the gate" and "Mend the fence" to Bayside
And Ravi may read only "Mend the fence"
When Meena opens Bayside on the app's page
Then she sees two visits, "Check the gate" and "Mend the fence"
When Ravi opens Bayside on the app's page
Then he sees one visit, "Mend the fence"
```

#### Scenario: Someone who may read none of the visits

```gherkin
Given two visits to Bayside
And Kiran may read visits, but neither of these two
When Kiran opens Bayside on the app's page
Then visits are among the kinds with none
And nothing tells Kiran that Bayside has visits
```

#### Scenario: A link the reader may not see

```gherkin
Given a visit and a delivery to Bayside
And Asha may read visits, but not which site a visit is to
When Asha opens Bayside on the app's page
Then she sees the delivery
And visits are not mentioned
```

### Requirement: The steps of a record are one list on any app's page

The platform SHALL offer one list of a record's steps, which an app can put on its page. Each step is a record of its own, opened by its name, with a tick, and room for what the app says of it. It says how many are done. Whoever may add steps types one and presses Enter, or pastes several lines for one each. One that is refused keeps its words and says why. Whoever may only look has nothing to tick or add.

#### Scenario: Three steps typed one after another

- **WHEN** someone types a step and presses Enter, three times
- **THEN** there are three steps, in that order, and the box is ready for a fourth

#### Scenario: A list pasted from a mail

- **WHEN** someone pastes four lines, each with a bullet before it, into the box
- **THEN** there are four steps, without the bullets

### Requirement: What a person presses in the list of steps is what is saved, on the record it was pressed for

A tick SHALL save what the person pressed, done or not done, whatever the step has become meanwhile, and SHALL save nothing when the step is already so. What is typed or ticked for one record SHALL be saved to that record, also when another record is opened before it is saved, and SHALL never show on the other. While anything is still on its way the list SHALL say so.

#### Scenario: Two people tick the same step

- **WHEN** Asha ticks a step while her earlier tick is still being saved, and Ravi ticks the same step meanwhile
- **THEN** the step is done, and Asha's tick does not undo Ravi's

#### Scenario: Another record is opened while steps are being saved

- **WHEN** someone types two steps on one task and opens another task before they are saved
- **THEN** both steps are on the first task, and the second task's box is empty
