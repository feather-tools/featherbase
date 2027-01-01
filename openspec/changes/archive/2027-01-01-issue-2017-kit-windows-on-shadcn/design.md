## Context

[ADR 0038](../../../adr/0038-the-ui-kit-is-built-on-shadcn-ui.md) settled how a shadcn/ui part comes into the kit: private, restyled, drawn where it stands and lifted into the browser's top layer. This change follows it for windows that are more than a question. The decisions below are the ones with a real alternative.

```mermaid
flowchart LR
  Retire --> Dialog
  Merge["Merge Into…"] --> Dialog
  Delete["Delete a record"] --> ConfirmDialog
  Dialog --> D["ui/dialog (shadcn Dialog)"]
  ConfirmDialog --> A["ui/alert-dialog (shadcn Alert Dialog)"]
  D --> W["ui/window: where it is drawn, its cover"]
  A --> W
```

## Decisions

### 1. Two parts, by what the window holds

`ConfirmDialog` is a question: a safe answer, an answer that goes ahead, and now other ways out and a refusal. `Dialog` is anything with content: fields, a list, its own row of buttons. The screen hands `Dialog` its buttons whole, since what they are differs per window; it hands `ConfirmDialog` words, since there the order, the colours and the safe default are the point.

Rejected: one part with a switch for each case. Its caller would have to know which settings go together.

### 2. Where the focus starts

On the first field; without one, on the first button. A field that opens a list as it is reached (a record picker) is passed over and the window itself has the focus: opening Merge Into… with a list already hanging over its words would hide what it says. A window whose main answer loses nothing may say so (`startOn`). `autoFocus` is not used inside a window: it moves the focus before the window has noted where it was, so it could not give it back.

### 3. Escape stops at the window

A record pane closes on Escape too, and hears the key first where the window is drawn inside it. The window takes the key and does not pass it on (Base UI does this for a key pressed inside it). An open list inside the window closes before the window does.

### 4. A menu keeps the focus on its button

A window opened from a menu has nowhere to give the focus back to once the menu is gone. The menu puts the focus on its own button as an item closes it, so every window opened from any such menu is right without saying anything.

Rejected: each window naming the button to go back to. Every screen would have to remember it.

### 5. The class joiner's rules are worked out ahead

shadcn's class joiner (`cn`) worked out its rules from a description each time a page loaded, and carried the code to do so. They are now a generated file in the kit, made by `pnpm --filter @featherbase/ui-kit class-rules` and checked fresh by a test.

Rejected: generating them in each build. The kit is also read as source, by the apps' tests and the packs, so every one of those builds would need the step.

### 6. One surface for every window

Make This the Default, Exit Act as and viewing only were grey and flat where the rest are white and raised. Every window now has the one surface, set in the kit, and says only its size (decided by the manager, 1-Jan-2027, after the first build had kept the three as they were).

## Risks / Trade-offs

- The focus waits on the window itself while an answer is carried out, and stays there after a refusal: the next Tab reaches its first control.
