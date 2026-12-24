## MODIFIED Requirements

### Requirement: An app gives its sidebar rows as data

An app SHALL give its own sidebar rows as data, never markup: fixed sections in its manifest's `sidebar`, and
changing rows through one runtime call. The platform SHALL draw both above its defaults, as it draws the Admin's own
groups, marking the open row. A manifest SHALL NOT name a row after a platform piece; a row the app gives while running SHALL
be drawn whatever its name, since people chose it (#1830). A row going to another site SHALL never be drawn, and
nothing an app puts inside the sidebar element SHALL be drawn (#1385).

#### Scenario: Declared rows open under the app

- **WHEN** an app's manifest declares a row whose address is `#jobs`
- **THEN** its sidebar shows that row, linking to `#jobs` on the app's own page

#### Scenario: Rows given at run time

- **WHEN** an app's page gives a row with a count of 12 and names it the open one
- **THEN** its sidebar shows the row with 12 beside it, marked as the open page, and in the rail the count is a badge on its icon

#### Scenario: A section that folds

- **WHEN** an app gives a section with its own icon, and the sidebar is collapsed to a rail
- **THEN** the section is that one icon, whose menu lists its rows

#### Scenario: A copy of a default piece

- **WHEN** an app's manifest names a row Recently Opened
- **THEN** Featherbase refuses the app when it is found, saying the row is one of the platform's own pieces

#### Scenario: A project people called Help

- **WHEN** an app's page gives a row for a project named Help
- **THEN** its sidebar shows that row, the command bar finds it, and choosing it opens the project
- **AND** the platform's own Help still opens the platform's help
