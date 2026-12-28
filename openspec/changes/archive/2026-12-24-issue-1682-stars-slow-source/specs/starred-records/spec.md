## ADDED Requirements

### Requirement: A slow outside source holds back only its own stars

When a starred record's outside data source is slow to answer, the user's other stars SHALL show without it. The slow source's own SHALL show when it answers, and the page of starred records says that more are still loading. Until then nothing says whether those records are open to the user.

#### Scenario: A store's source is slow

- **WHEN** the user has starred the task "Call the electrician" and a store from an outside source that takes a long time to answer
- **THEN** "Call the electrician" is listed after a short wait, and the store joins it when the source answers

### Requirement: Stars that can't be read say so

When the user's stars could not be read, each star SHALL say so, and pressing it SHALL ask for them again.

#### Scenario: The server is out of reach for a moment

- **WHEN** the stars could not be read, and the user presses the star beside a record
- **THEN** the stars are read again, and each shows whether its record is starred
