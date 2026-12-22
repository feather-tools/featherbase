---
name: explain-diff
description: Explain a code change as one HTML page the owner can read. Small mode (the default) explains a finished diff, branch or PR. Big mode starts before any code, as a brief that turns the owner's problem into the problem, the output and done-when, and finishes the same page as the hand-off. Use when the owner asks to explain a change, diff, branch or PR, asks for a brief, or asks for a change that shapes the design. In this repository, use this one rather than a personal explain-diff-html skill.
---

# Explain Diff

One page per change, for a reader who will own it.

## Which mode

| | Small (the default) | Big |
|---|---|---|
| When | After the change is built | Before any code, then finished after the build |
| For | A fix, or a change contained in one area | Work where the owner's input could change the design: data models, naming, architecture, permissions, business rules, new screens |
| Page | Background, intuition, what changes for people, quiz | Also the problem, done-when, decision cards, before and after, verdicts |

- Use small without asking.
- When the owner asks for a change that fits big, recommend it in one line with the reason, and let them decide. If they say no, build the change and explain it in small mode at the end.
- When the owner names a mode, use it.

For big mode, read [big-changes.md](big-changes.md) before you start and follow it. The rest of this file is small mode, then the rules both modes share.

## Small mode

The page has four sections, and no code:

- **Background.** Explain the existing system this change touches; explore the surrounding code broadly for this. We don't know how much the reader knows, so give a deep background for beginners (say it can be skipped), then a narrow one directly relevant to the change.
- **Intuition.** The essence of the change, not the full details. Use concrete examples with toy data, and figures and diagrams liberally.
- **What changes for people.** What someone will see or do differently, what stays the same, how it was checked, and anything to watch out for.
- **Quiz.** See below.

Make it one long page with section headers and a table of contents.

## Code is left out unless the reader wants it (both modes)

Most readers need what a change does and why, not how the code does it. So by default the page has no code walkthrough, no code snippets, and no file or function names outside a link to the PR.

- **Suggest it when it matters.** If understanding the code is important for this change, say so when you hand over the page, in one line with the reason: "Want the code walkthrough too? The new rule sits in one place that every save passes through." Good reasons: the reader will maintain this code, a pattern others will copy, or a trade-off only the code shows.
- **Suggest it only to a developer** who has the time and interest. If you don't know whether they are one, ask in the same line. Offer once; a no, or no answer, means leave it out.
- **On a yes, or when they ask for it up front**, add a section **Code** to the same page: a high-level walkthrough of the changes, grouped and ordered as a story.

## Where the page goes (both modes)

- Save it in `~/explanations/`, in the home folder of the person you work for. Create the folder if it is missing. Never save it in the repository or in `/tmp`, which the computer clears.
- Name it `YYYY-MM-DD-explain-<slug>.html`, starting with today's date, so the folder sorts by time. A page with its own pictures gets a folder of that name, with the page as `index.html`.
- Open it for them in Chrome: `open -a "Google Chrome" <file>` on a Mac. Elsewhere, use the default browser. When they are following from another device, send the file as well.
- Publish it online only when they ask, or when someone else has to read it and they agree.

## Quiz (both modes)

Five multiple-choice questions on this change. Medium difficulty: the reader has to understand the substance to answer them, and there are no gotchas. Ask about behaviour and reasons; ask about code only when the page has the code section. When the reader clicks an answer, say whether it was right and why. The goal is to help them check that they have actually understood.

## Writing (both modes)

- Write with the clarity and flow of Martin Kleppmann, engaging and in classic style, with smooth transitions between sections.
- Lead each section with its conclusion. Explain any word coined during the work, or replace it.
- Don't claim something works unless a check showed it. Say when something is a guess.
- In a public repository, use made-up examples only.

## Format and diagrams (both modes)

- One self-contained HTML file with its CSS and JavaScript inside. No tabs for the top-level structure. Basic responsive styling, so it can be read on a phone.
- Pick a small number of diagram families and reuse them. Two useful kinds: a very simplified version of the screen the user sees, and a system diagram showing data moving between components, with example data.
- No ASCII diagrams. Use simple HTML for diagrams, and HTML lists for lists of things.
- When the page has code, always use `<pre>` for it. A custom styled div **must** have `white-space: pre-wrap`, or the browser collapses the newlines. Scan every code block for this before saving.
- Use callouts for key concepts, definitions and important edge cases.
- Before showing it, render the page headless at desktop and phone width: no page errors, no sideways scroll, and the quiz answers when clicked.
