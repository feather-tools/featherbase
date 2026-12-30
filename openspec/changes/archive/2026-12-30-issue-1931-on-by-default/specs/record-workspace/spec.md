## REMOVED Requirements

### Requirement: Enable collaboration deliberately without hiding existing content

**Reason**: the owner decided on 30-Dec-2026 that platform features are on by default.

**Migration**: a site that wants one off switches it off for that Table.

## ADDED Requirements

### Requirement: Collaboration is offered on every Table unless switched off

Comments, files, assigning and tags SHALL be offered on every Table, existing and new, until an administrator switches one off for a Table. A Table only the server writes, a sub-table, a view, and comments and files themselves SHALL offer tags alone, and a settings Table none, unless switched on. Switched off, a feature SHALL offer no controls and keep what is there readable. A switch grants no permission. While a record has no files or nobody assigned, each SHALL take one line.

#### Scenario: Existing collaboration remains readable when disabled

```gherkin
Given Tenkasi has an assignment, a tag, a file and a discussion
When the user opens Tenkasi with collaboration disabled
Then the existing collaboration is readable without collaboration mutation controls
And the user can still consult its audit history
```

#### Scenario: A new Table offers everything

```gherkin
Given a Plant Table with nothing switched on or off
When the user opens Tenkasi, which has nothing on it yet
Then the user can label it with a tag, comment, attach a file and assign somebody
```
