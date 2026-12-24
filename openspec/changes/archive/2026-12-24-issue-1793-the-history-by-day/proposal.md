## Why

A record's history repeats itself: every line has the person's name, a full date and time, and words such as "changed … from … to …" (#1793). An empty value is written two ways. It is hard to see what happened on a certain day.

## What Changes

- The history is grouped by day, under a heading; inside a day there are only times.
- Each changed column is one row: its name, the old value, the new value. An empty value is a dash, everywhere.
- Changes one person makes one after another name them once.
- One menu holds how the history is read: which kind is shown, the order, whether earlier days are folded, and which side the times are on. It starts with everything, newest first, open.
- The order, the folding and the side are remembered for the person; what is shown is not, and while something is hidden the history says so.
- Comments, questions, answers, decisions, notes and replies keep all they show and offer; their time moves beside them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `comments-and-history`: the order of the history, reading a change, and reading the history by day.
- `permissions-and-roles`: an empty value in a person's history is a dash.

## Impact

- **ui-kit:** how the comments and history panel is drawn, so every app and the Admin get it. No data, address or app interface changes.
