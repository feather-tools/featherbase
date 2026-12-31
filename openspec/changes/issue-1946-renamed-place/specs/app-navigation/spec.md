# App Navigation

## MODIFIED Requirements

### Requirement: An app's pages are recent places

On an app's page the platform SHALL record the page the app's open sidebar rows name, with nothing declared by the app: the rows' words, the app's title and the row's address. It SHALL stay one entry, under its newest name and with all its visits, when the app rewrites the row's address and when the row is renamed (#1946). Pages that several open rows name, or that share only the app's bare address, SHALL stay apart. A page no sidebar row names SHALL NOT be recorded. Recently Opened, Frequent and the command bar SHALL offer it like any other place (#1549).

#### Scenario: An app's page is recorded

- **WHEN** someone opens an app page that the app's sidebar row "Notes" names
- **THEN** Recently Opened lists Notes, and choosing it opens that page in that app

#### Scenario: Several open rows

- **WHEN** someone opens an app page on which two sidebar rows are open, "All Tickets" and the type "Backfill"
- **THEN** Recently Opened lists one place, "All Tickets · Backfill", which opens that page

#### Scenario: Frequent counts an app's page

- **WHEN** someone has opened an app's page twice and five other places since
- **THEN** Frequent lists the page

#### Scenario: A page no sidebar row names

- **WHEN** someone opens an app page that no sidebar row names
- **THEN** nothing is added to Recently Opened

#### Scenario: A renamed page

```gherkin
Given Asha often opens the project "Shop Move", which an app's sidebar lists
When the project is renamed "Shop Move 2027" and she opens it again
Then Recently Opened, Frequent and the command bar list it once, as "Shop Move 2027", with all her visits
```
