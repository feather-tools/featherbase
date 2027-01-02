## Context

Four places wrote a notice, each with its own sentence that held the record's name. The list has to name the record as it
is called now, and to leave it out for someone who can no longer open it.

## Decisions

- **A notice stores what happened, not a finished sentence.** It keeps its kind, who it is from, the record or page, the
  app and an optional second line. One table of words turns that into the row the reader sees, when they read it.
  Rejected: storing the sentence, which goes stale on a rename and keeps a name the reader may no longer see.
- **One route answers the list, ready to draw.** The server decides the words, the link and whether there is one, as it
  decides who sees what. Rejected: reading the Notification Log as a Table and judging links on the screen.
- **Marking is one call for one, some or all,** and answers with those it changed, which is what Undo sends back.
  Marking all names the newest notice shown, so one that arrives meanwhile stays unread.
- **Nobody marks for another person,** a tester acting as them included: they would miss it.
