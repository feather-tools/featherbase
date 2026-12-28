# Showing the rules: tags, as an example

What a contributor saw for tags, in this order. Do the same for your feature, with its own rows from `has_role` and
`permission`.

## 1. What is a rule?

**A sentence that must stay true, whoever tries, from wherever.** For example: *"A visit is changed only by someone who plans
visits."*

## 2. Where does it live?

**Who has which role:** `has_role`

| person | role |
|---|---|
| Meena Iyer | Visit Planner |

**What each role may do:** `permission`

| ref_table | role | operation |
|---|---|---|
| visits.visit | All | read |
| visits.visit | Visit Planner | read |
| visits.visit | Visit Planner | create |
| visits.visit | Visit Planner | update |

"All" means everyone who is signed in. Arun has no other role, so he can read a visit but not change it. To let him change
visits, you give him a role. Nobody touches the code.

## 3. Now the new thing: who may tag?

Notice there is no "tag" operation in that table. So we must decide what tagging counts as.

**Way A: like reading.** If you can open the visit, you can tag it.
- **Easy:** Arun sees a broken gate and tags it "urgent" straight away.
- **Prevents:** protecting a tag. Arun can also remove Meena's "urgent", though he may not change the visit.

**Way B: like changing.** Only planners may tag.
- **Easy:** tags can be trusted, because only planners put them there.
- **Prevents:** help from the people who are on site. Arun has to phone Meena.

**Way C: its own operation,** a "tag" row in `permission`.
- **Easy:** each team decides for itself.
- **Prevents:** it just working. Someone must set it for every table, and until then nobody can tag.

**Featherbase has Way A.** The people on site notice things first.

## 4. Now something ordinary happens

- **"Urgent" is gone and the visit was missed. Who removed it?** With Way A it could be anyone who can read the visit, so a
  record of who removed it matters more.
- **Arun types a tag and is offered "closing the shop"**, a tag on a visit he may not open. Now he knows. So there is a second
  rule: *you're only offered tags from records you may open.*
- **Someone skips the screen** and sends the request straight to the server. Hiding a button stops nobody. **So the server must
  hold the rule; the screen only shows it.**

## 5. Write it down once

Each rule becomes one plain sentence, and that sentence is the name of the test that proves it: *"someone who cannot read the
row can neither see nor change its tags"*. The next person reads the test names to learn the rules, and if someone breaks
one, that test fails.
