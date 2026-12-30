## Context

ADR 0021 made `/mcp` a thin layer over the HTTP API: each tool call is one inner request with the caller's token, the tools are generic, and none is written per Table. The API has since grown (an app's actions and reads, row actions, comments, assigning, sharing) and the tools did not follow. #1806 has the owner's words and the live case.

```mermaid
flowchart LR
  agent[Agent] -->|access token| mcp["/mcp tools"]
  mcp -->|inner request, same token, marked as an agent's| api["/api routes"]
  api --> app["An app's actions and reads"]
  api --> rows["Rows, row actions"]
  api --> around["Comments, assigning, tags, sharing"]
  reach["Reach list: every /api route has a decision"] -. checked by a test .-> api
  reach -. names .-> mcp
```

## Decisions

### A few generic tools, not one per action

`list_app_actions`, `run_app_action` and `run_app_read` take the app and the action as arguments, as `query_rows` takes the Table. `list_table_actions` and `run_table_action` do the same for the row and Table actions the platform registers (retire, reactivate, submit, rename, bulk edit). Rejected: a tool per app action, built from each app's declaration. It gives each action its own input shape and its own label, but an instance with six apps would list over a hundred tools, the list would differ per person, and ADR 0021 already refused a tool per Table for the same reason.

### An app describes its operations in its declaration; one that says nothing is listed by name

Each action and read may carry `description` (what it does), `input` (each payload field, with a line on what it takes) and, for an action, `destructive`. The platform passes them on and checks none of it against the payload: the app's handler still decides, and its refusal says what was wrong. An operation with no description is listed with its name and marked as not described, so the agent can still run what its person can. Rejected: a JSON Schema per action that the platform validates. It is a second place for each app's rules to drift from its handler, and more than any app declares today. Rejected: hiding undescribed operations. Every app built so far would then offer nothing until rewritten.

### One tool runs every action, labelled as changing data; the list says which are destructive

A tool's label is fixed when the tools are listed, so `run_app_action` and `run_table_action` are labelled as altering existing data, which is the label a careful client asks its person about. The list marks each action that its app calls destructive, and each row action as reading or writing. Rejected: an extra `confirm` argument the server demands for destructive actions. It protects by refusing rather than by showing, and an agent would learn to send it always. Rejected: two tools, one for destructive actions. The split would rest on a flag apps may not set.

### The agent supplies the idempotency key

`run_app_action` requires `idempotency_key` and passes it to the API unchanged. A key made by the server would differ on a retry, which is the one case the key exists for.

### Row actions stay as the API has them

Retire and reactivate go through `run_table_action`, with no version check, because the API's row actions check none. `delete_row` says it is permanent and names retiring as the way back. Rejected: `retire_row` and `reactivate_row` (the proposal in #1805). Two more tools for two of the eight row actions, and the next row action would again have none.

### What the caller may run comes from one new read on the API

`GET /api/app_operations` answers the apps the caller may use (entry Table readable, the app's own gate passed, switched on and running) and, in each, the actions and reads the caller's roles allow. It leaves out reads that answer only through the record pages. Only System Managers could list an app's actions before, so there was no route to build on, and ADR 0021 puts a capability on the API first.

### Every API route has a recorded decision

`apps/server/src/mcp-reach.ts` names, for each `/api` route, the tool that reaches it or the reason it is left to the person. A test compares it with the routes the server registers and fails on a route with no decision, a decision for a route that is gone, or a tool that does not exist. Rejected: a document. Nothing would fail when it fell behind.

### What stays with the person

Signing in and out, passwords and sign-in methods; access tokens, agent connections and service accounts; viewing or acting as someone else; installing, upgrading and removing apps and instance settings; a person's own screen (theme, saved views, stars, list settings); uploading a file's bytes. The reason for each is in the reach list. An agent that could mint tokens could outlast the token its person gave it.

Roles and grants have no tool of their own, but they are rows: a System Manager's agent can change a Person's roles or a Permission with the row tools, as it could since #1083. Whether to close that is the owner's open decision; this change neither promises nor alters it.

Purge, which deletes rows together with their history, also stays with the person. The API guards it with a confirmation, and an agent would give that confirmation itself, so nothing would stand between a mistaken call and a loss no one can undo. `run_table_action` refuses it and `list_table_actions` leaves it out; its preview stays readable. Rejected: offering it because a System Manager may do it on the screen. Parity yields here to the principle of refusing what cannot be undone.
