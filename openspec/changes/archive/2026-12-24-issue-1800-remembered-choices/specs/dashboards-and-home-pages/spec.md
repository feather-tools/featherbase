# Dashboards and Home Pages

## MODIFIED Requirements

### Requirement: Pin a routine as shortcuts

Once the user has kept returning to the same couple of destinations across
several separate days, the home page SHALL offer to pin them together, and
pinning replaces that offer with shortcuts to those destinations that stay,
on every device, until the user unpins them.

#### Scenario: A routine gets offered as a pin

- **WHEN** the user has kept opening the same two destinations on several
  different days
- **THEN** the home page offers to pin them, and pinning turns the offer
  into shortcuts that stay on the home page until the user unpins them

### Requirement: A team view shows changes, not views

A System Manager SHALL be able to switch the activity trail to a team view,
which shows everyone's changes and sign-ins but never what a colleague
merely looked at. The view they pick SHALL be the one they next see, on every
device. Each row SHALL name the person and show their main role
(System Manager if they hold it, otherwise another role they hold; nothing
for someone with no role), and SHALL NOT show an opaque id or an email address.

#### Scenario: The team view stays to changes, not views

- **WHEN** a System Manager switches to the team view
- **THEN** they see who changed what and who signed in, but not what anyone
  merely looked at

#### Scenario: Rows name the person and their role

- **WHEN** a System Manager opens the team view and a colleague with the
  System Manager role has made a change
- **THEN** the row shows that colleague's name followed by "System Manager"

#### Scenario: A person with no name still reads as a person

- **WHEN** a colleague has no full name on record
- **THEN** the row shows the part of their email before the "@", never the
  whole address or an internal id
