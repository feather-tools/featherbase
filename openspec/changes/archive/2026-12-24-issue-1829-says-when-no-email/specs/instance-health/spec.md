## ADDED Requirements

### Requirement: A production site without email says so

A production site with no mail server sends nobody anything. Instance health SHALL say so, with how to connect a mail
server. A site that is not production SHALL show nothing about it (#1829).

#### Scenario: A production site sends no email

```gherkin
Given the user runs a production site with no mail server
When the user checks its health
Then the user is told the site sends no email and how to connect a mail server
And once a mail server is connected the check passes
```

#### Scenario: A development site sends no email

```gherkin
Given the user has a development site with no mail server
When the user checks its health
Then nothing is said about email leaving the site
```
