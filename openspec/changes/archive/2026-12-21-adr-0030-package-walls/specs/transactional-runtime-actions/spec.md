## MODIFIED Requirements

### Requirement: action_helpers_preserve_caller_authority

Handlers SHALL receive unknown payload, caller identity, immutable host-authorized
operation scope, host validation rejection and narrow document helpers, never a
raw SQL transaction or caller override.

#### Normative details for the whole requirement

Helpers SHALL restrict access to declared tables (the app's own or another
app's), ordinary caller table, row, field and reference permissions, and
current app availability. On Featherbase's own tables the caller's permissions
SHALL decide, as on any other; the package declares no permissions for them.
Bound sources and privileged platform configuration SHALL be refused. Activity
reads SHALL require document read access and redact inaccessible version fields.
Comment helpers SHALL be append-only; discussion reads SHALL use the authorized
document activity helper. List helpers SHALL refuse cross-table related filters.
Every action SHALL use the declaration's action-role semantics; labelling an
action read-only SHALL NOT grant mutation helpers to read-only roles.

#### Scenario: malformed_action_payload_or_attempted_bypass
- **WHEN** a handler rejects malformed payload or requests undeclared/private storage
- **THEN** the command fails and no partial rows or history survive
