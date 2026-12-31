## MODIFIED Requirements

### Requirement: A record opened inside an app is a recent place

A record a person opens on the app's own page SHALL be recorded, by its link or by its row in a shared list, under the identity the Admin gives it. One a list opens by itself SHALL NOT be. A record SHALL have one entry. On an app's page it SHALL open inside that app; elsewhere, on the app's page it was last opened on, else in the Admin for someone who can use it. A link to the Admin or another site is left alone. A record without a title SHALL have the name its link showed (#1549).

#### Scenario: A record opened inside an app

- **WHEN** someone clicks a record link that opens the record on the app's own page
- **THEN** Recently Opened lists the record by its title, and choosing it opens the app's page for it

#### Scenario: A record only the app shows

- **WHEN** someone clicks the link of a record that only the app lets them read
- **THEN** Recently Opened lists it under the name the link showed

#### Scenario: One entry per record

- **WHEN** someone opens a record in the Admin, then clicks its link inside an app
- **THEN** Recently Opened has one entry for the record, which opens the app's page for it

#### Scenario: A record opened by its row in a list

```gherkin
Given someone is on an app page with a list
When they click a row and its record opens beside the list
Then Recently Opened lists the record by its title, and choosing it opens the app's page for it
```
