# Showing the patterns: tags, as an example

What a contributor saw for tags, in this order. Do the same for your feature, with the parts it could use.

## 1. What is a pattern?

**The way we already do something, so the next person does it the same way.** People notice when it breaks: tags work one way
on this page and another way on that one.

## 2. Where do they live?

In one shared box of parts, the **UI kit**. Every app's page takes its parts from there:

| What you need | The part we have |
|---|---|
| Show a record's tags | `Tags` |
| Show its files | `Files` |
| Show who it's assigned to | `Assignments` |
| Pick a person | `PersonPicker` |
| Show any record as a link | `RecordLink` |

You can see each of them, with its states, in Storybook (`pnpm --filter web storybook`). So first look there and ask: **do we
already have this?**

## 3. Now the new thing: the Visits page needs tags

The Admin already had them. Three ways:

**Way A: build tags for Visits.**
- **Easy:** you can start at once, and it's exactly what Visits wants.
- **Prevents:** the same tags everywhere. The two will slowly drift apart.

**Way B: copy the code from the Admin.**
- **Easy:** it's the quickest, and it works today.
- **Prevents:** fixing something once. Every fix must now be made twice, and nobody remembers the second place.

**Way C: tidy first, then use it.** Move the Admin's tags into the shared box, and both use the same part.
- **Easy:** the next app gets tags in one line.
- **Prevents:** a quick start. The tidying comes first, as a step of its own, and the Admin must still work the same.

**Featherbase did Way C.** That's why an app can have tags just by naming the record.

## 4. Now something ordinary happens

*"An administrator switches tags off for Visits."* The buttons must disappear.

- **`Tags`** asks the server itself. Every page is right, without doing anything.
- **`Files` and `Assignments`** wait for the page to tell them (as of December 2026). If a page forgets, the buttons stay.

Three parts of the same kind, with two ways of doing one thing. Whoever builds the fourth will copy one of them, maybe the
wrong one.

## 5. Platform or app?

Ask: **would another app want this, without knowing anything about ours?**

- **Tags on a record:** yes. It belongs to the platform.
- **"Plan today's route for the visits team":** no. It stays in the Visits app.
- **Not sure:** keep it in the app, in one place, with nothing about Visits inside it. When a second app asks, it can be moved
  up, and both use it.
