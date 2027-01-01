## Context

The row write pipeline (`apps/server/src/row-write.ts`, #1984) holds the order of a save's steps in three zones. Its third zone, what follows the commit, was still run by each caller. Submit, cancel and rename still stored the row with a statement of their own.

```mermaid
flowchart LR
  S[save / update / retire] --> P[saveRow]
  W[workflow action] --> C[changeStoredRow] --> P
  SC[submit / cancel] --> C
  R[rename] --> C
  P --> Z1[1 before the save: hooks, scripts, checks]
  Z1 --> ST[(the row is stored)]
  ST --> Z2[2 after the save, same transaction: hooks, scripts]
  Z2 --> Q[queued on the transaction]
  Q -->|the outer commit| Z3[3 Email Rules, webhooks, after_commit]
  Q -.->|rolled back| X[dropped]
```

## Decisions

1. **`saveRow` queues zone 3 itself, and refuses to run where it could not wait.** It registers the zone on the commit it is inside (`afterCommitOf`, an action transaction), and throws when there is none, because the zone would then run at once inside a transaction that may still be undone. Rejected: a callback each caller passes (the copy that let a workflow action run it at once), and running it at once when nothing is waiting (silent, and wrong in exactly the case that matters).
2. **A failure in zone 3 is logged, not raised.** The save has happened and is answered as saved; before, a plain save raised a broken `after_commit` hook to its caller while a save inside an action logged it. Rejected: raising it, which tells the person their save failed when it did not, so they save again.
3. **Two steps are quiet, each with its written reason**: an assignment rule's stamp (it is part of what follows the new row's commit, whose webhooks and `after_commit` hooks run next and carry the assignee) and Act as Undo (it reports the rows it touched itself; nothing followed it before). Rejected: letting both be followed like any save. The stamp would send a second webhook, for an update, before the new row's own.
4. **A connected Table's save is followed by the Email Rules and the webhooks only**, as before. Rejected for this slice: the `after_commit` hooks, approvers and assignment rules too; nothing asks for it and an assignment rule's stamp cannot write a connected row.
5. **Live updates stay with the HTTP route.** The route still publishes the row's event after the save answers. Rejected for this slice: publishing from zone 3, which needs every route's own publish removed in the same change (`apps/server/src/index.ts`, in another change's hands today) or sends each event twice.
6. **Submit and cancel keep their own hooks and their own notices.** Order: `before_validate`, `validate`, `before_save`, then `before_submit` / `before_cancel`; the row is stored; `after_save`, `on_update`, then `on_submit` / `on_cancel`. Only the stage and the stamp are stored, as for a workflow action. After the commit: the Email Rules and webhooks of the step (`on_submit`, `on_cancel`), as before, and now the `after_commit` hooks. Rejected: also the `on_save` Email Rules and the `on_update` webhooks, which would send two notices for one submission.
7. **A rename stores the row through the pipeline; the links that follow it stay the engine's sweep.** The checks see the row under its new id, with its lines, and may refuse it; the statement that moves a Sub-table's lines and the one that re-points every Reference in other Tables stay as they are, in the same transaction, so a refusal undoes them too. Rejected: running the whole trigger chain of every row that links to the renamed one: a rename of one customer would run the checks of every order, and any one of them could refuse it.
8. **Delete is left to #1966** (PR #2002), which turns it into a retirement and so puts it on the pipeline.
