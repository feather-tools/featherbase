## Why

When one app is switched off, an assistant that asks which Tables it can work with gets a refusal and no list at all, though every other app is fine (#1764). The same happens when an app is on but can't run on this server. The same fault stops other things too: opening or saving another app's record that links to the off app, listing nested rows that both apps hold, and saving a page that names one of its Tables. The owner's rule: an app is not affected by the errors of another app.

## What Changes

- An assistant is given the Tables of every other app. The off app's Tables are left out, there and wherever a person is offered the Tables they can open.
- Another app's record opens, and saves, while it links to a record of the off app. The link stays as it is. A new link to a record of one of the off app's own Tables is still refused.
- Rows nested in the records of several apps are listed for the apps that are on.
- A page that names a Table of an off app can be saved. The columns it names there can't be checked until the app is back on.
- Deleting, permanently deleting and renaming still refuse, on purpose: a record of the off app may point at the row.
- Any other failure still shows. Nobody sees anything they could not see before.

## Capabilities

### New Capabilities

### Modified Capabilities

- `agent-access`: the list of Tables leaves out those of an app that is off or can't run.
- `trusted-runtime-packages`: an app that is off or can't run stops only itself.
- `runtime-pages`: a page that names a Table of such an app can be saved.

## Impact

- Server only. No migration, no new route. One shared way to tell "this Table's app is off or can't run here" from every other failure.
