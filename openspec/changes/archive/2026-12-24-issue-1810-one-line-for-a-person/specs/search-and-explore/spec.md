## MODIFIED Requirements

### Requirement: A person in search reads who they are

Each person in search SHALL read their name and, under it, muted, their line
(`person-line`): code · role at place. Role, place and standing come from an app
that describes people; without one, or when it fails or is late, the line reads
code or email, and never an error. A person SHALL also be found by their current
employee code where the viewer may see it (#1345, #1810).

#### Scenario: Three people with one name

- **WHEN** an admin searches a name three staff members share
- **THEN** each result reads its own code, role and place, and no two results read the same

#### Scenario: Someone who has left

- **WHEN** the person found has left
- **THEN** their result reads "Former Staff", the day they left where the viewer may read it, and their code

#### Scenario: Someone with no employee code

- **WHEN** the person found has no employee code and no role or place
- **THEN** their result reads their name and email
