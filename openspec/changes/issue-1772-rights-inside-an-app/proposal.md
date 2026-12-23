# Rights inside an app (#1772)

## Why

Giving someone an app today means finding the right roles and knowing which Tables each role reaches. The owner
asked for one simple idea: say which apps a person has, and, where an app needs it, say how much they may do in it,
for records and for actions alike. This change is a trial of that idea, built for real so it can be tried on
screen. It follows #1770 point 5.

## What changes

- A person has a list of apps, and one **level** in each. An app that declares nothing has one level: everything.
- An app may declare levels in its `featherbase.json` (`rights`): for each Table, view, add, edit and delete, each
  no, their own or all; and which of the app's actions the level may use.
- An action declares the Tables it changes. Whoever may use the action gets what the action does, on a record they
  can see, even where they could not edit it by hand. Columns an app names as "only by actions" are set by no one
  by hand at any level.
- A site may change a level; the change is marked and survives an upgrade. A site may also allow one person one
  more thing, with a reason and an optional end date.
- One screen says what a person can do in an app, and where each right comes from.
- The server holds to this on every route, because a level is compiled into the same role and grant rows every
  route already reads. A level is held only through the list of apps: a role of that name ticked by hand counts
  for nothing.

## Not in this change (designed only)

Moving Tickets, Dash and client apps to levels; universal apps and Ask For Access (#1770 points 2 and 3); business
roles that give apps; someone other than a System Manager giving an app; rows by team, store or "names me";
hiding columns by level; a delete inside an action; previewing what an upgrade does to levels.

## Open question for the owner

Columns set "only by actions" are closed to every level, but a System Manager can still set them by hand, and so
can a hand-made grant on the Table. Whether that stays is the owner's call.
