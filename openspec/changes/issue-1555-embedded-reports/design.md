> **Status of the decisions below:** D1 to D6 and D8 were approved by the owner on 15-Dec-2026 (as relayed by the manager session). D7 was rewritten on 22-Dec-2026, after the owner decided that Business Roles belong to the platform ([ADR 0030](../../../adr/0030-packages-and-modules.md), section 2). Three choices under "Open, for the owner" wait for his answer; nothing that depends on them is built.

## Context

```mermaid
flowchart LR
  reader([Reader]) --> page[Report page<br/>Shop Floor]
  page --> reads[Report reads<br/>platform server]
  reads --> scope[Reader's places<br/>scope provider]
  reads --> filters[Reach to filters<br/>platform, slice 1]
  reads --> rows[(Report rows<br/>and grants)]
  reads --> engine{{Report engine<br/>interface}}
  engine --> dive[MotherDuck Dives<br/>first engine]
  app[App manifest<br/>declares reports] -.-> reads
```

Today the boxes "Report page", "Report reads", "Reach to filters" and the rows' rules are one client app's code. The scope provider and places are already the platform's.

## Decisions

### D1. The platform serves reports; an app only declares them

The platform lists a reader's reports, opens one and gives reports. An app says in its manifest that it has reports, which scope keys narrow them and which engine opens them.

- **For:** the second app with reports writes nothing; one place enforces "never wider than the reader's reach"; one page to keep in the platform's look.
- **Against:** a new platform surface to keep stable; the first app's special cases (a report with its own pickers, the retry of a slow report) must become general or be dropped.

Rejected: keep the code in the app and give it a kit of helpers. Each app would still wire reads, grants and a page, and each could wire them differently. That is today's cost, spread thinner.

### D2. Report rows stay in the app's own Table, which the manifest names

The app keeps its report Table (and bundles). The manifest names it and maps its columns to what the platform reads: name, engine id, filter shape, filter keys.

- **For:** rows, ids and grants already in production do not move; no migration of live data; "Add a report" writes where rows already are.
- **Against:** a column map is one more thing to declare; two apps' reports cannot be listed together without reading two Tables.

Rejected for now: one platform Table for every app's reports. It is the cleaner end state, but it rewrites live rows and every grant that points at them, on an instance in use. Revisit when a second app has reports; adoption of existing Tables (#1524) makes the move possible later without a rewrite.

### D3. A report's filters come from a closed set of shapes over two scope keys

A place says **where** (a store) and sometimes **which part of it** (some subcategories). The app declares the two scope keys; the platform calls them outer and inner. A report takes one of four shapes:

| Shape | The report is sent | Refused when |
|---|---|---|
| one | one outer value the reader chose, and its inner values or "whole" | the chosen value is not in their reach |
| whole | every outer value the reader holds whole | they hold none whole |
| each | each outer value with its inner values or "whole" | never: an empty reach is sent as empty |
| none | nothing about the reader | never |

- **For:** with four shapes, "never wider than the reach" is a property each shape is tested for once. A report whose shape cannot express a reach is refused, never widened.
- **Against:** a report that needs a third key, or a shape outside the four, needs a platform change.

Rejected: a per-report template or expression that builds the filters. It can express anything, including a filter wider than the reach, and no test can prove it never does.

### D4. A report engine is three verbs; Dives are the first engine

An engine can: open a report for a reader with a set of filters; say which filter keys a report reads; list the reports that could be added. The platform owns everything else (reach, grants, the page, the log).

- **For:** the feature's shape is "a report with filters for a reader", not "a Dive". A second engine (another BI tool, a platform-drawn report) implements three functions.
- **Against:** the interface is drawn from one engine; the second will bend it.

Rejected: build the feature around Dives and generalise later. The Dive's own words (its state keys, its ready message, its session) would spread through the page and the reads, which is how the client app's code got its shape.

**As built (slice 2):** `reports.open({ engine, id, account, token, state })` answers the frame to show, or why not. The engine owns the address it calls, its time limit, what counts as a failure and where its frames are served. The read's secrets are bound to the helper, so the engine blanks them from any answer it keeps. The other two verbs (what a report reads, what can be added) come with Add a report.

### D5. A long reach is shortened by code prefixes the app declares

Where inner values are codes in levels (two digits a line, four a group), the app declares the prefix lengths. The platform sends the shortest prefix the reader wholly holds, and the report matches by "starts with". A prefix is sent only when the reader holds every known code under it.

- **For:** a reader of many whole lines stays a few hundred bytes (an engine refused a reach of 25 × 695 codes); the rule that keeps it from widening lives beside the shapes.
- **Against:** only fits codes that nest by prefix; another hierarchy needs another rule.

Rejected: leave shortening to each engine. The "never widen" proof would then be per engine.

### D6. Until the platform serves the reads, an app reaches the mapping through its read context

Slice 1 moves only the mapping. The app's reads still exist, and an app's server module imports nothing from the platform, so the platform hands each read a `reports` helper **bound to that reader's places**. The app cannot pass other places in. The code is one file of the `shared` package that imports nothing, so an app's unit tests can stand the real helper in for the platform.

- **For:** works on `main` today; the binding is stricter than the app's own code was; the same helper serves an app whose report page is its own complex screen.
- **Against:** one more member on the read context; an app's unit tests reach the helper by a path into the platform until the app SDK (#1538) exports it.

Rejected for this slice: the app imports the mapping from the app SDK package and passes places itself. It would stack this work on a third unmerged line, and a plain import cannot bind the reader's places: the app could pass any.

### D7. A report is given to a person, a Featherbase role or a Business Role, and the platform answers for all three

Owner, 22-Dec-2026: "Business Roles belong to the platform", and the aim of ADR 0030: "move all sorts of permission ideas, role-based access control, role-level filtering, all of that into the platform, and every app should use this." So the platform works out who was given which report with nothing asked of a package.

```
  Asha opens her reports
        |
        v
  platform: who is Asha?
    - the person Asha             (the platform knows)
    - her Featherbase roles       (the platform knows)
    - her Business Roles + areas  (the platform works out, once they move in)
        |
        v
  platform: which grants name one of those?  ->  her reports, each with why
```

- **For:** one rule, in one place, for every package; "why does she see this report" is answered by the platform; a package with reports writes no grant code.
- **Against:** giving to a Business Role works only after Business Roles have moved into the platform. Today their rows and their working-out are a client package's code, and they read that client's own Tables (titles, merchandise assignments, clusters).

What the platform can answer today, checked on `packages-and-modules`:

| Receiver | Can the platform say who holds it? |
|---|---|
| A person | Yes |
| A Featherbase role | Yes |
| A Business Role | Not yet: nothing of Business Roles is in the platform |
| A job (an HR title), as the old rules give | No: titles are a client's Tables |

**Not carried over** from the unmerged draft of this slice (PRs #1584, #1585, #1586):
- "A group the package answers for" as a receiver. It existed because the platform could not say who holds a job or a Business Role, so the package was asked. With Business Roles in the platform, nothing is asked of the package.
- A separate small door in the SDK for the grant rule. Its only user was the client package evaluating the rule itself.
- Reading grant rows through a reader the package hands over. ADR 0030 took down the wall that made it necessary: the platform reads the rows itself, as the person or as the platform.

**Carried over** from that draft, since it is platform code and has its tests: the rule for a report reaching someone directly or through a bundle, "already given" spotted before a second grant is written, a grant that names no clear receiver giving nothing, and grants read fresh on every request.

Rejected: keep asking the package which groups a person is in. It keeps a second place that decides access, which is what the owner's aim removes.

### D8. The slices are reordered: the engine before the reads, grants before the list

> Decided in the owner's absence (11-Dec-2026, by the author, as the manager session asked). Changes nothing a person sees.

"The platform lists a reader's reports" needs the rule for who was given which report. That rule is the grants slice, and in the client app it is tied to Business Roles, which the owner has yet to place. So the order becomes: reach to filters (done), **the engine** (slice 2), grants, the reads that list and open, the page, Add a report.

- **For:** every slice moves something whole; no hook is added that a later slice removes.
- **Against:** the visible prize (an app with no report reads of its own) comes later.

Rejected: the platform's read asks the app "may this person open this report?" through a hook. It unblocks the reads now, but the hook is exactly what the grants slice deletes.

## Open, for the owner

Each is his to decide. Nothing that depends on one is built until he answers.

### O1. Do grants to a job stay?

Under the old rules a report can be given to a job, such as the HR title "Store Manager". Under Business Roles it is given to the Business Role "Store Manager", which a person holds through their title, a merchandise assignment or a hand change.

```
  Old rules:        Vendor Sales  ->  job "Store Manager"            (HR title)
  Business Roles:   Vendor Sales  ->  Business Role "Store Manager"  (title, assignment or by hand)
```

- **A. No job receiver.** A report is given to a person, a Featherbase role or a Business Role. A grant to a job reaches nobody in the platform's rule; it is given again to a Business Role first. For: one idea of "position". Against: an instance still deciding by the old rules must switch to Business Roles before its reports move to the platform's rule.
- **B. Keep the job as a fourth receiver.** The platform asks Business Roles' Title Map who holds a title. For: the old rules keep working unchanged. Against: two ideas of "position" live on in the platform, and the old rules never retire.

Recommended: A. It needs one fact from the owner: whether the live instance already decides by Business Roles.

### O2. Where are grants kept?

```
  A. Platform Table          B. The package's Table         C. Row access (#1459)
     report grant               (as today, named in            each Table says who
     (one, for every             the package's manifest)       reads which rows
      package)
```

- **A. A platform Table for report grants.** For: a grant is a permission, and the owner's aim puts permissions in the platform; it points at platform rows (person, role, Business Role); one "who has what and why" across packages. Against: the client's existing grant rows are copied over once, by a step in the client repository, rehearsed on a restored snapshot.
- **B. The package's own Table, named in its manifest.** For: no rows move. Against: the platform reads a Table whose shape a client owns, through a column map, and a client Table has to point at platform Business Roles.
- **C. The platform's row access (#1459).** For: one permission system. Against: not merged; no bundles, no "given by", no "why".

Recommended: A. Report rows themselves stay where D2 put them (the package's Table); this choice is about grants only.

### O3. Which comes first: reports, or Business Roles' move?

```
  A.  reports now (person, Featherbase role)  ->  Business Roles move  ->  + Business Role receiver
  B.  Business Roles move  ->  then all of reports
  C.  both in this change
```

- **A. Reports first.** This change builds giving to a person and to a Featherbase role, on the platform's rule. Business Roles move in their own change and issue; giving to a Business Role is added when they arrive. For: each piece is small and whole. Against: until then the client package keeps its own grant rule, because its grants to Business Roles cannot be answered by the platform.
- **B. Business Roles first.** For: reports are then built once, complete. Against: reports wait on a large move (about 1,860 lines of server code in the client package, reading 14 of that client's Tables).
- **C. Both here.** For: one hand-over. Against: a very large change, across permissions that #1632 and #1634 are changing now.

Recommended: A.

Not asked now: how the platform learns each person's title, merchandise assignment and cluster for Business Roles. That is the first question of the Business Roles change.

## Risks

- **Throwaway seam (D6).** When slice 2 lands, the app stops calling the helper. It stays for apps with their own report page; if none appears, it is removed.
- **A second copy of the prefix rule.** The client package's Business Roles screen shortens codes for its own summary with its own copy of the rule (34 lines). It goes when Business Roles move into the platform.
- **Words stored in rows.** The client app's rows store its own names for shapes and its refusals are read by its page. Slice 1 keeps a small adapter in the app that maps them; slice 2 replaces it with the manifest's column map (D2).
