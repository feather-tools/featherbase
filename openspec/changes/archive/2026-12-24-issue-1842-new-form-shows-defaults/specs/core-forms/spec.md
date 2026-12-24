## ADDED Requirements

### Requirement: A new record's tick box shows what will be saved

On a new record, a tick box nobody has touched SHALL show the value the record will be saved with, so a column that
starts as on is ticked from the start. Unticking it SHALL save the record with it off (#1842).

#### Scenario: Left alone

- **WHEN** an administrator adds a person and leaves Enabled as it is
- **THEN** Enabled is shown ticked, and the person is saved as enabled

#### Scenario: Unticked

- **WHEN** the administrator unticks Enabled before saving
- **THEN** the person is saved as not enabled
