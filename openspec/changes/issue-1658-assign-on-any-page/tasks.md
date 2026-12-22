## 1. Tests first

- [ ] 1.1 Scenarios on the server: a reader sees the names and nothing else; someone who can't open the row is refused
- [ ] 1.2 Scenarios on the made-up app "other": assigned on its page and in the Admin, both ways, and the person told; someone who may not assign sees only the names
- [ ] 1.3 The component alone: refusals, a dropped network, nothing offered until the server says yes, controls inside `<Writes>`

## 2. Build

- [ ] 2.1 Server: the read, in a route file of its own
- [ ] 2.2 UI kit: `Assignments`, exported from the public list
- [ ] 2.3 Admin: `components/Assignments.tsx` wraps it

## 3. Check

- [ ] 3.1 Code review by a fresh agent, looking hardest at who can read and change what
- [ ] 3.2 The checklist in the issue, checked by an independent verifier in the real UI
