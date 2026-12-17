## Decisions

### D1. The grant: System Manager by default, an app's role as the override

`testerApp` answers for a System Manager even when no app declares `viewAs`: an entry with no app, which acts. When an app does grant the tester (Act as or View as role), that app's people read still finds and describes people, but a System Manager always acts. Why: acting is no more than a System Manager can already do (every change is still the person's own and is refused when the person could not make it), and "make the common case easy" says the instance owner should not need an app to switch it on.

### D2. The platform describes people from the Person table

With no app, the picker finds enabled, non-built-in people whose name or email contains what was typed, and shows each with their email in the line beneath the name (`code`). The view-as picker's "never an email" rule is about what an app's answer may leak to a tester who is not a System Manager; a System Manager already reads every Person. The state says `people: 'platform'` so the picker asks for "Name or email" instead of Dash's "Name, code, or job and store".
