## Context

The manager session delegated the form (15-Dec-2026): "Pick the simplest form and record it as decided by the manager." Each choice is recorded here and in the PR.

## Decisions

### D1. The module joins the settings a take-over applies

`module` is applied at a take-over and listed as a difference marked applied, the same rule as the list order and history (#1587). Its home page follows, as for any Table in that module.

### D2. A waiting grant is stored on the app's install record

A grant on a Table the instance doesn't have is added to `installed_app.waiting_grants` and logged (`app_grant_waits`). After every install and upgrade, each app's waiting grant whose Table now exists is provisioned the way install provisions grants, recorded in the app's grants, removed from the waiting list and logged (`app_grant_added`).

Rejected: retrying every declared grant that has no permission rows. A grant an admin removed by hand would come back at the next install. Only what was set aside is retried.

```mermaid
flowchart LR
  A[install or upgrade grants] --> B{Table here?}
  B -- yes --> C[grant applied]
  B -- no --> D[waiting_grants + activity log]
  E[any later install or upgrade] --> F{waiting Table here now?}
  F -- yes --> C
  F -- no --> D
```

### D3. An upgrade uses an existing role as it is

A role the new version declares that the instance already has is used: its grants are added to it, it is not recorded as the app's creation (so uninstall leaves it), the preview lists it as `{ use: role }`, and the activity log records `app_role_used`. This is what install already does with an existing role.

Rejected: taking the role over (recording it as the app's). Uninstalling the app would then remove a role that predates it, with its holders.
