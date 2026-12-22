## MODIFIED Requirements

### Requirement: The path bar shows only for a real path

A list or row page SHALL show the path bar, with its Back, Forward and Recent paths, only when the path has been to two or more places. Steps that only filter the same list, or the same record in its pane, are one place, named by the first of them; choosing that place opens it as it was last left. With one place the bar SHALL NOT show, since it would only repeat the page's heading and the filter chips, and nothing else shows in its place. Each filter is still a step the browser's Back undoes. The bar has no Copy link: the address has the link. A person's remembered walks SHALL be offered in the sidebar's Recently Opened, so a walk can be reopened after signing in (#1288, #1678).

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
