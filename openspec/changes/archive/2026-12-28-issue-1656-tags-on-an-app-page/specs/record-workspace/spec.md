## MODIFIED Requirements

### Requirement: Enable collaboration deliberately without hiding existing content

Tags SHALL be on for every Table, existing and new, until an administrator switches them off for one. A settings Table, which is a single record, offers none. Assignments, files and discussion SHALL each need explicit Table-level UI enablement, off by default for existing and new Tables. Disabled features SHALL offer no add, edit or remove controls, but their existing content SHALL remain readable under the original access protections; enablement SHALL grant no server permission.

#### Scenario: Existing collaboration remains readable when disabled

```gherkin
Given Tenkasi has an assignment, a tag, a file and a discussion
When the user opens Tenkasi with collaboration disabled
Then the existing collaboration is readable without collaboration mutation controls
And the user can still consult its audit history
```

#### Scenario: Only explicitly enabled collaboration can be added

```gherkin
Given a Plant Table with nothing switched on or off
When the user labels Tenkasi with a tag
Then the tag is saved and the other empty collaboration features stay absent
```
