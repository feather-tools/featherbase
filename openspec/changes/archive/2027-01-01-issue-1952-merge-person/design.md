# Design

Only the decisions with a real alternative. The owner approved building this in autopilot; each decision was taken by the builder and is repeated in the PR body for the owner to overrule.

## 1. What moves is decided by the person registry, not by a hand list

`person-registry.ts` already classifies every text column of every relation Featherbase owns, and a test fails when a new column is unclassified. The merge walks that classification:

| Column | What the merge does |
|---|---|
| A platform column the registry declares as a person id | What `MERGE_FATE` in `person-merge.ts` says: `move` or `stays`. A test fails when a declared id has no fate, so a new platform column cannot be forgotten. |
| A Reference to Person on any other stored Table | Moves. |
| The child rows of a person (roles, any custom sub-table) | Move. |
| A Data column of an app's Table whose value is exactly the closed person's id | Moves. Person ids are opaque and unique, so an exact match is a person. This is how a plain-text person column (`dash.role_assignment.person`) is found without naming it. |
| A link to a row of any Table that names the closed person | Moves. |
| A Settings Table's value that is exactly the closed person's id | Moves. |
| A Data Scope or a share of the closed person's own record | Moves to the kept record: who could see the one sees the other. |
| Who created, changed or retired a row; logs; history | Stays. Readers resolve through `replaced_by`. |

Rejected: a list of tables in the merge. It would miss every app's Tables and rot with each new one.

## 2. Nothing is deleted; a row the kept person already has is left where it is

A row of the closed person is a twin when the kept person has a row of the same relation that is equal in every column except the key, the person and the bookkeeping columns. A twin is not moved. Nor is a row whose move the database refuses (a unique or exclusion rule). Both stay on the closed record, which is switched off, and are counted in the answer.

Rejected: deleting duplicates and recording them for Undo (the older design). It needs a row image per deletion and a recreate path; leaving them costs nothing, loses nothing and makes Undo a plain re-point.

## 3. Clash rules for ways of signing in

- Linked sign-ins (Google, Microsoft, a connected HR login, open invites, ended links): all move. The database already allows one person several links of one method, and each link is unique across people, so none can clash.
- Password: the kept person's own password stays. Only when they have none does the closed person's move. Otherwise it stays on the closed record, where it opens nothing. The merge keeps a mark of a moved password (an MD5 of its stored hash, which opens nothing) so an Undo can tell whether it is still the same one.
- Email and username: the kept person's stay. Empty ones are filled from the closed record. The closed record's are cleared either way, so the address is free to be given to the kept person by hand later and no longer reads as "in use".
- Access tokens and assistants' connections are not moved. They stop working with the closed record and work again if the merge is undone. A token acts with its owner's roles, so moving one would hand a machine the merged person's wider access unasked.
- Data Scopes move like any row. Where the closed record was limited to some rows of a Table and the kept one was not limited, the kept person becomes limited too. The preview says so. Narrower is the safe side; the manager removes the rows afterwards if that is not wanted.

## 4. Who may merge

A new Permission operation `merge`, valid on Person only, as `read_identifiers` is. A System Manager has it through the usual bypass; any role can be granted it. On top of the right:

- the person merging is never one of the two;
- someone who is not a System Manager merges (and undoes a merge of) only records that hold no role they do not hold themselves, and never a System Manager's. Otherwise the right would be a way to hand out roles, or to add a way in to an account with more access than their own (found in review);
- the right is granted for all people or not at all: a grant for "their own rows" is refused.
- both records must be ones the person may open, since the comparison shows what is on them;
- never from a test-mode or preview sign-in (#473): a merge gives a record more ways in;
- never by a service account, whatever roles it holds.

The right is as strong as giving out roles: whoever holds it can give one record everything another has. Only a System Manager can grant it (Permission is theirs to write, #437), and nobody needs to: a site that wants merging kept to System Managers grants it to no role.

Rejected: hard-coding System Manager (the issue asks for a granted right); a Person-write check (too wide: anyone who edits names could move sign-ins).

## 5. Undo restores what still stands as the merge left it

The merge records, per relation and column, the keys of the rows it moved, and the before and after of each person field it changed. Undo moves back the rows that still point at the kept person, restores each field that still holds the merged value, switches the closed record back to what it was, and answers with what it could not put back. It is refused while a later merge builds on this one (the kept record has since been merged away, or the closed record now points elsewhere), and names that merge.

An Undo is refused while the kept record is switched off and the closed one was on before the merge: the person has left since, and the Undo would switch a record of theirs back on. Invitations that are waiting outlast the address moving between the two records, both ways: the database drops a person's invitations when their address changes, so the merge and the Undo put them back.

When both records have an address or a username and they differ, the closed record's is not carried over, and the comparison says so: a password, or a first Google or Microsoft sign-in, under it will not find the kept record.

Undo does not bring back: sessions the merge ended (people sign in again); a row, address, username or password changed since the merge; and a column that has since been dropped or is no longer one a merge moves. It restores nothing the merge never touched: the rows left on the closed record were never moved.

Rejected: refusing Undo as soon as anything changed since. A sign-in stamps the link it used, and the owner renames the kept record by hand after merging, so "nothing changed" would almost never hold.

## 6. No chains

A record that was already merged into the closed one is re-pointed to the kept one by the same walk (`person.replaced_by` is a Reference to Person), so the hop is always one. Merging into a replaced or switched-off record is refused.

## 7. An assistant may merge, which is an exception to #1925

#1925 keeps who holds which role, and how people sign in, from an assistant on /mcp: an instruction hidden in something it reads must not become a grant. A merge changes both. The owner asked for merging to be open to an assistant all the same (#1952), so these actions do not carry that refusal. What stands in its place: the assistant acts with its person's right and no more, the comparison is a separate read that changes nothing, the action's own description tells it to ask its person first, both records' Activity say an assistant did it, and it can be undone. Closing it again is one line (`assertNotAnAgent` in `merge_into` and `undo_merge`).

## 8. The surface is three row actions on Person

`merge_preview` (read), `merge_into` and `undo_merge` (write), plus `merges` (read: what the page needs to offer them). Row actions are already listed and run by an assistant through `list_table_actions` and `run_table_action`, and the Admin calls the same routes, so there is one path and one set of checks.

Rejected: `POST /api/people/merge` as the older design had it: a second route family to keep in step with the assistant's tools.
