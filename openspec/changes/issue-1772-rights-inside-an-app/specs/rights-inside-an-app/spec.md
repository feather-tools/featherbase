# Rights Inside An App

## ADDED Requirements

### Requirement: A person is given an app, at a level

A person SHALL be able to use an app that is given by level only while the app has been given to them, or to a role
they hold, at one level, and not past its end date. An app that declares no rights, roles or grants SHALL have one
level that allows everything in it. Only a System Manager SHALL give, take or change this, and a System Manager
SHALL be able to use every app. A role named for a level or a job that is ticked on a person by hand SHALL count
for nothing.

#### Scenario: An app that declares nothing

- **WHEN** a System Manager gives a person an app that declares no rights
- **THEN** the person can open it and read, add, edit and delete its records, and a person who was not given it
  can do none of these

#### Scenario: An end date passes

- **WHEN** a person was given an app until a day that is over
- **THEN** they can no longer read its records or use its actions

#### Scenario: A role ticked by hand

- **WHEN** a person who was not given an app holds, by hand, the role one of its jobs is compiled into
- **THEN** they can read none of its records

### Requirement: A job holds its pages, records and actions together

An app SHALL be able to declare named jobs. A job SHALL say which of the app's pages it opens, what its holders may
do with each of the app's Tables (view, add, edit and delete: no, their own, or all) and which of the app's actions
they may use. A level SHALL be a set of jobs, and its holders SHALL have what its jobs allow, added together. The
server SHALL hold to a job for reading, lists, search, saving, deleting, importing, exporting and connected
assistants alike.

#### Scenario: Their own and all

- **WHEN** one person holds a level whose jobs view their own claims and another holds a level whose jobs view all
- **THEN** the first sees only the claims they made, by list, by search and through a connected assistant, and
  the second sees every claim

#### Scenario: A level adds its jobs together

- **WHEN** a level holds the jobs File Claims and Decide Claims
- **THEN** its holder can file a claim of their own and approve someone else's

### Requirement: Every Table has its own jobs

Every Table of an app SHALL have a View job and a Change job that no author writes. A declared job SHALL NOT allow
editing or deleting more records than it allows viewing, and a declaration that breaks a rule SHALL be refused when
the app is checked.

#### Scenario: A Table's own jobs

- **WHEN** a person who has an app is also allowed the job View of one of its Tables
- **THEN** they can read every record of that Table and change none

#### Scenario: A mistake in the declaration

- **WHEN** an app's rights name a Table, a page, an action or a job the app does not have, include each other in a
  circle, or allow editing what they do not allow viewing
- **THEN** the app is refused when it loads, and the refusal names the mistake in words

### Requirement: Using an action gives what the action does

An app's action SHALL be usable only by a person who holds a job that includes it. An action SHALL declare the
Tables it changes; while it runs it SHALL be able to write those Tables for a person who could not edit them by
hand, and only on a record that person can view. Columns an app declares as set only by actions SHALL be refused
when a person holding any job sets them by hand.

#### Scenario: Approving without the right to edit

- **WHEN** a person whose jobs may view every claim, edit only their own, and use Approve approves another
  person's claim
- **THEN** the claim is approved, and the same person setting its status by hand is refused

#### Scenario: An action outside the person's jobs

- **WHEN** a person none of whose jobs includes Approve tries to approve a claim
- **THEN** it is refused

#### Scenario: An action on a record the person cannot see

- **WHEN** a person who views only their own claims uses an action of their job on someone else's claim
- **THEN** it is refused and the claim is unchanged

#### Scenario: The buttons on a record

- **WHEN** a person opens a record
- **THEN** it offers the actions their jobs allow that fit the record's step, and no others

### Requirement: Access is given to a person or to a role

A System Manager SHALL be able to give an app at a level, or a job, to one person or to a role of the site. Everyone
who holds the role SHALL have it while they hold the role, and SHALL lose it when the role is taken from them. The
platform's own roles (System Manager, All, Guest) SHALL NOT be given an app or a job this way. What a person has
SHALL be everything given to them and to each role they hold, added together.

#### Scenario: A role holds a job

- **WHEN** a System Manager gives a job to the role Store Team
- **THEN** a person holding Store Team can do what the job allows, and a person who does not hold it cannot

#### Scenario: The role is taken away

- **WHEN** Store Team is taken from a person
- **THEN** they can no longer do what the job allowed

### Requirement: One more job beyond a level

A System Manager SHALL be able to allow a person, or a role, one more job of an app they already have, with a
reason and an optional end date. In an app with levels, the reason SHALL be required and the app SHALL have to be
given first. A System Manager SHALL be able to change which jobs a level holds on their site; the change SHALL be
shown as this site's own beside what the app says, SHALL stay when the app is upgraded, and SHALL be able to be put
back.

#### Scenario: One more job, with a reason

- **WHEN** a System Manager allows an Approver the job Pay Claims until a day, saying why
- **THEN** that person can mark a claim as paid until that day, and another Approver cannot

#### Scenario: No reason

- **WHEN** a System Manager allows one more job in an app with levels without saying why
- **THEN** it is refused

#### Scenario: A level changed on the site

- **WHEN** a System Manager adds the job Pay Claims to the level Approver, and later puts the level back
- **THEN** Approvers can mark a claim as paid in between, and not after

### Requirement: The Admin is an app with jobs

The Admin SHALL appear in the list of apps, with jobs and no levels. A person who holds one of its jobs SHALL be
able to open the Admin, SHALL be offered only the pages their jobs open, and SHALL be refused every other
management page and request. A System Manager SHALL have every job.

#### Scenario: One job in the Admin

- **WHEN** a person who holds only Link MotherDuck Accounts signs in
- **THEN** they can open that page and link an account to a person, and they are refused Instance Health, Jobs,
  Apps, Settings and every other management request

### Requirement: The Admin's two jobs

Two Admin jobs SHALL exist. **Link MotherDuck Accounts** SHALL open the page of that name, answer its requests, let
its holder read MotherDuck Accounts and set only the Person of one, and show them only the names and identity lines
of people that the page needs. **Watch Health And Jobs** SHALL open Instance Health and Jobs, and let its holder
run a failed job again.

#### Scenario: Only the Person of an account

- **WHEN** that person saves any other column of a MotherDuck Account, adds one, deletes one or imports them
- **THEN** every account keeps its other values, and none is added or deleted

#### Scenario: People stay closed

- **WHEN** that person asks for the list of people, one person's record, an export of people, or people through a
  connected assistant
- **THEN** it is refused

#### Scenario: Watching

- **WHEN** a person who holds only Watch Health And Jobs signs in
- **THEN** they can read Instance Health and the jobs and run a failed job again, and they cannot start, switch
  off or change a job, nor link a MotherDuck account

### Requirement: What is never a job

No job SHALL give: making someone a System Manager, roles and permissions, installing, updating or removing apps,
settings and secrets, sign-in methods, service accounts or access tokens. A job that names one of these SHALL be
refused when it is declared. Holding a job SHALL NOT let a person give access, change their own access, or change
a Table that decides access.

#### Scenario: A job that names what is never given

- **WHEN** a job of the Admin is declared with the Table of roles, the Apps page or the request that installs an app
- **THEN** the declaration is refused, in words that name it

#### Scenario: A job holder tries to widen their access

- **WHEN** a person who holds only one Admin job asks to give an app or a job, to save a role on a person, or to
  change a permission
- **THEN** each is refused

### Requirement: A refusal names the job

When a page or a request is closed to a person and a job would open it, the refusal SHALL name that job.

#### Scenario: A closed Admin page

- **WHEN** a person who does not hold Watch Health And Jobs opens Instance Health
- **THEN** the page says it needs the job Watch Health And Jobs, and the server's answer to its request says the same

### Requirement: One screen says why a person can do something

For a person and an app, the platform SHALL say each job the person holds and each thing they can do, and where it
comes from: the level they were given, a level or a job given to a role they hold, one more job with who allowed
it, when and why, a level as changed on this site, or being a System Manager. A person SHALL be able to read this
about themselves; only a System Manager about others.

#### Scenario: Every source is named

- **WHEN** a person holds a level themselves, a job through a role, and one more job with a reason
- **THEN** the explanation names the level, the role and the reason beside the jobs each one gives
