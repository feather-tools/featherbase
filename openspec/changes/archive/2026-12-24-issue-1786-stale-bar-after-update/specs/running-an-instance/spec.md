## ADDED Requirements

### Requirement: An update reaches every browser

After the platform is updated, the next page a person opens SHALL draw the new version's bar and sidebar, whatever their browser kept from the earlier version. A file that belongs to an earlier version and is gone SHALL be answered as not found, never with a page.

#### Scenario: A browser kept the earlier version's files

```gherkin
Given a person's browser kept the platform's page and bar from before an update
When the platform is updated and they open an app and the Admin again
Then both arrive in the new version
```

#### Scenario: Nothing changed since the last visit

- **WHEN** a person opens a page again and the platform was not updated
- **THEN** the server says nothing changed, without sending the page or the bar again

#### Scenario: A page asks for an earlier version's file

- **WHEN** a page asks for a file that only an earlier version had
- **THEN** the server answers that it is not found
