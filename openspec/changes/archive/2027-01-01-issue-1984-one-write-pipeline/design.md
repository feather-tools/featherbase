## Context

The row write pipeline (`apps/server/src/row-write.ts`) holds the order of a save's steps and stores the row. The five saves of `document.ts` already call it (a structure-only commit on this branch). This change moves the two paths that ran no hook onto it.

```mermaid
flowchart LR
  S[save / update / retire] --> P[saveRow]
  W[workflow action] --> C[changeStoredRow] --> P
  A[assignment rule's stamp] --> C
  P --> Z1[1 before the save: hooks, scripts, checks]
  Z1 --> ST[(the row is stored)]
  ST --> Z2[2 after the save, same transaction: hooks, scripts]
  Z2 --> Z3[3 after the commit: email rules, webhooks, after_commit]
```

## Decisions

1. **A platform step writes only its own columns.** A workflow action and a rule's stamp go through `changeStoredRow`: the hooks and scripts see the whole row as it will be and may refuse it, and only the columns the step names are stored, whatever a hook changes. Retire already works this way. Rejected: storing every column a hook changed, as a person's save does. It would let a script rewrite a submitted row through an approval, and needs the per-column write rights a platform step does not have.
2. **A workflow action is stamped; a rule's stamp is not.** The action sets `updated_at` (as before) and now `updated_by` to the person who took it. The rule's stamp leaves both alone, as before: it runs after the new row has been answered to its maker, whose next save echoes the `updated_at` they were given. Rejected: stamping it, which would refuse that next save as "modified after you loaded it".
3. **A refused stamp is skipped, not raised.** The stamp runs after the new row's commit, beside the webhooks and after-commit hooks of that save. A refusal is logged and the field left empty, as for a field the instance settings file locks. Rejected: raising it, which would drop the webhooks that follow.
4. **After a workflow action's commit, what follows a save follows it**: webhooks for an update and the `after_commit` hooks, beside the Email Rules and the live update it already sent. A rule's stamp sends nothing of its own: the new row's webhooks, which run after it, already carry the stamped row.
5. **No history entry yet for a workflow action.** The action is kept in the workflow's own record, as before. Rejected for this slice: a Version as well, which would show the step twice wherever both are read.
