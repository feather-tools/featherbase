# Tickets

Where people ask for help and support works through it. One app for every client (#2030): what differs between them is a setting.

- **One page**: the platform's sidebar, a list as a table or a board, and the open ticket beside
  it or on the whole page. The list itself (search, keys, layouts, picking, the pane) is Featherbase's `RecordList`; what a
  ticket's row, card, groups and pane say is here.
- **The server decides** who may do what (`src/server.ts`); the page draws only the moves its `detail` answer allows
  (`src/moves.ts`).
- **What an assistant reads**: each action and read in `featherbase.json` says what it does, who may and what it takes. It is
  written from `src/server.ts`: change the two together.
- **Private and public**: a ticket's subject, status, people and comments are read by everyone who opens Tickets. Its
  message, details and files are read by whoever raised it, whoever has it, support, and people it is shared with.
  Files of a private ticket are kept on `tickets.request` for that reason.
- **Settings** (App Setting, "Set Up Tickets" in the page's "…"): who is support, who may be assigned work, who
  verifies, approves and gives access. Until somebody is named as support, tickets can be raised but not assigned.
- **Conversation is in Comments**; "What Was Done" is the record of the work: moves and their reasons, evidence, linked work
  (#1492). Only a note for support alone is still written there, on a private ticket: a comment cannot be kept to support.
- **Whose ticket it is**: a System Manager may raise a ticket for somebody else ("Raised For") and change who raised one,
  with a reason. The ticket then says "Raised by A for B": B is its raiser, and A made it.
- **Public Update**: what support says of how a ticket is going, from "…". Everyone who opens Tickets reads it, the earlier
  ones stay under Earlier Updates, and the email about a resolved ticket carries it.
- **Who is told by email**: whoever a ticket is assigned to, and whoever raised it once it is resolved. No other change of
  status tells anyone, and nobody is told of their own click. A last state
  that says the ticket was refused, withdrawn or not needed counts as cancelled (`endsUndone`). The page says "told" only where
  the person acting can see that the other has an email address, and not "by email": it cannot ask whether
  the site sends any (feather-tools/featherbase#1829).
- **Comments** need switching on once per site: a Metadata Override on `tickets.ticket`, `enable_discussion` = `true`.

## Check a change

```bash
npm run typecheck && npm test
```

Then in a browser, on a local Featherbase started with `--made-up-data`:

```bash
FEATHERBASE_API_URL=http://127.0.0.1:8000 node scripts/seed-made-up.mts
```

Start that Featherbase with `SMTP_HOST=127.0.0.1 SMTP_PORT=2`: the app says that somebody is told only where the site sends
email, and nothing answers there, so none leaves.

```bash
SITE=http://localhost:5173/tickets/ npm run test:browser
```
