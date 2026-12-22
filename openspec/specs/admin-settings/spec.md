# admin-settings Specification

## Purpose
How an instance's tools are found in the Admin: the sidebar is for moving around, and the tools are on one Settings page, grouped, each shown to the people who may use it.

## Requirements

### Requirement: The Admin sidebar is for moving around

The Admin sidebar SHALL list places to go: its Modules, the platform's defaults and All Tables. Its tools SHALL be on one Settings page, opened from a Settings entry at the sidebar's foot. While people wait for access, a System Manager SHALL see their count on that entry (#1623).

#### Scenario: A System Manager finds the tools on Settings

```gherkin
Given a System Manager while two people wait for access
When the user looks at the Admin sidebar
Then it lists All Tables and Settings, and not New Table, Import Data or Access Tokens
And Settings shows 2
When the user opens Settings
Then it offers New Table, Import Data, Past Imports, Glossary, Access Tokens, Waiting For Access, Apps, Jobs and Instance Health
```

### Requirement: Settings groups the tools

The Settings page SHALL group the tools as Data, Data Sources, People And Access and This Instance. Each tool SHALL show under the condition its sidebar link had, and a group with none SHALL be left out (#1623).

#### Scenario: Someone who is not a System Manager

```gherkin
Given a person who can use the Admin but is not a System Manager
When the user opens Settings
Then it offers Glossary and Access Tokens only
```
