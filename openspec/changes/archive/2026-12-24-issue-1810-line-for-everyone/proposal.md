## Why

A person's line showed their code, role and store only to a viewer who may read people's records. Everyone else read a name, and an email while searching. The owner decided (24-Dec-2026, #1810) that everyone signed in reads the full line: all staff see everyone's code, role and store wherever a name is shown.

## What Changes

- Everyone signed in reads a person's full line wherever a name was already shown or found. For someone from outside that is their position, company and label.
- That includes people from outside who sign in, such as a Consultant or a Vendor.
- **Unchanged**: whose record opens, who can be found and by what, when an email is shown, the day someone left, codes kept restricted or hidden, and what someone who isn't signed in learns (nothing).
- An automation is still told only what its own roles read.
- While choosing, someone who may not read people's records now sees the email only where the line needs it, as everyone else does.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `person-line`: who is told the line.
- `finding-people`: what a search answers someone who may not read people's records.
- `trusted-runtime-packages`: a job's business role and store in the line.

## Impact

- The server's Person Label and people search. Every screen draws what the server answers, so none changes.
