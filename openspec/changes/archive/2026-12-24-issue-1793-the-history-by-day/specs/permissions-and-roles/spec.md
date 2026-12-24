# Permissions and Roles

## MODIFIED Requirements

### Requirement: Roles given at creation are in a person's history

Creating a person with roles SHALL record one history entry naming who created them and the roles they were given. That entry alone SHALL NOT keep the person from being deleted, and SHALL go with them. A later change to the person SHALL still keep them from being deleted.

#### Scenario: A person created with a role shows it in Activity

```gherkin
Given the user is an administrator
When the user creates a person with the role "Rh Clerk"
Then the person's Activity shows the user created them
And it shows "Roles" as "— → Rh Clerk"
```

#### Scenario: A person with only their creation entry can still be deleted

```gherkin
Given a person created with the role "Rh Clerk", and not changed since
When the person is deleted
Then the person and their roles are removed
And no history is left behind
```
