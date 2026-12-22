## 1. Tests first

- [x] 1.1 Scenarios on the server: a reader sees the names and nothing else; someone who can't open the row is refused
- [x] 1.2 Scenarios on the made-up app "other": assigned on its page and in the Admin, both ways, and the person told; someone who may not assign sees only the names
- [x] 1.3 The component alone: refusals, a dropped network, nothing offered until the server says yes, controls inside `<Writes>`

## 2. Build

- [x] 2.1 Server: the read, in a route file of its own
- [x] 2.2 UI kit: `Assignments`, exported from the public list
- [x] 2.3 Admin: `components/Assignments.tsx` wraps it

## 3. Check

- [x] 3.1 Code review by a fresh agent, looking hardest at who can read and change what
- [x] 3.2 The checklist in the issue, checked by an independent verifier in the real UI
- [x] 3.3 Fixes from the checks: a retired to-do is no longer shown as an assignment; the notification names the assigner, not their id
