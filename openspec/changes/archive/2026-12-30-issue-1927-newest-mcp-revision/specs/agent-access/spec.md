## ADDED Requirements

### Requirement: An agent may speak the newest revision of the protocol, or one before it

An agent that speaks revision 2026-07-28 of the Model Context Protocol SHALL be answered in it, and one that speaks a revision before it SHALL be answered as it always was, at the same address, with the same tools, rights and refusals. The list of tools SHALL come in the same order each time, and SHALL say that the agent's app may keep it for five minutes, for that person only.

#### Scenario: Two assistants of one person, one of them older

```gherkin
Given Asha's agent that speaks the newest revision, and one that speaks the one before it
When each lists the tools, opens the customer "Acme Traders", and adds a person, which Asha may not
Then both got the same tools and the same customer
And both were refused in the same words
```

### Requirement: An agent can say which version of Featherbase a site runs

An agent SHALL be told the version of the platform, its commit's date and short id, when it connects and when it asks, with when the site was last started. On a client's own site, built from the client's own commit, it SHALL be the platform's version, and where that is not known the agent SHALL be told so.

#### Scenario: Is this site up to date?

```gherkin
Given a client's site that runs the platform's version "2026-12-30-5d8fd0d9a", built from the client's commit "c11e47c0de"
When Asha asks her agent which version of Featherbase this is
Then it says "2026-12-30-5d8fd0d9a", and since when the site is running
But where the platform's version is not known, it says "unknown", never the client's commit
```
