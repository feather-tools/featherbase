## ADDED Requirements

### Requirement: An app can ask whether email leaves the site

Featherbase SHALL tell an app's reads, actions and jobs whether an email sent now leaves the site for a real inbox, so
that no page of the app says a person was told by email when nobody was (#1829).

#### Scenario: A site without a mail server

- **WHEN** an app asks whether email leaves a site that has no mail server
- **THEN** the answer is no

#### Scenario: A site with a mail server

- **WHEN** an app asks the same on a site with a mail server connected
- **THEN** the answer is yes
