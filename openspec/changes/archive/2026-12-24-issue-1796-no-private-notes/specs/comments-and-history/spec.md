# Comments and History

## MODIFIED Requirements

### Requirement: Comment on a row

People allowed to comment on that table SHALL be able to add a comment to a
row they can open, and every comment, a note included, SHALL be visible to
anyone who can read the row, and to no one else, whatever their access to
comments in general.

#### Scenario: Add a comment

- **WHEN** a user with permission to comment on the table comments
  "Following up with the supplier" on a row
- **THEN** the comment appears there for anyone who can read the row

#### Scenario: Asha's note

```gherkin
Given Asha and Ravi can both open the order "Racks"
When Asha keeps the note "Ask for the yearly price, @ravi-1654" on "Racks"
Then Ravi sees the note on "Racks", and is told that Asha mentioned him
And someone who can't open "Racks" does not see it
```

#### Scenario: Not allowed to comment

- **WHEN** a user whose role does not allow commenting tries to comment
- **THEN** it is refused and no comment is saved

#### Scenario: A row the user cannot open

- **WHEN** a user whose role may comment, but who cannot read a row, tries to
  comment on it by naming it
- **THEN** it is refused, no comment is saved and nobody mentioned in it is
  notified

#### Scenario: Comments on someone else's row

- **WHEN** a user who may read only their own orders looks through all
  comments
- **THEN** they see the comments on their own orders and none on anyone
  else's

## REMOVED Requirements

### Requirement: Keep a note only for yourself

**Reason**: The owner removed private notes from the platform (#1796).
**Migration**: A note kept private becomes an ordinary note, seen by everyone who can open the record.
