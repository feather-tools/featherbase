# Usable on Any Device

## ADDED Requirements

### Requirement: A question keeps the keyboard until it is answered

A question that must be answered first, such as whether to leave unsaved changes, SHALL keep the keyboard until it is answered, and SHALL take Escape or a click outside it as the safe answer. A screen reader SHALL be read the question and what the answer does.

These scenarios need a real keyboard and a real page; a browser test (`apps/web/e2e/leave-question.spec.ts`) and the stories of the part that draws the question, run in a browser, prove them.

#### Scenario: The keyboard stays in the question

- **WHEN** the user has unsaved changes on a form, follows a link, and presses Tab again and again
- **THEN** the focus moves between the two answers and never reaches the page behind

#### Scenario: Escape answers from anywhere

- **WHEN** the question is open and the user presses Escape, wherever the focus is
- **THEN** the question closes as if they had chosen to stay, and their changes are still on the form
- **AND** the focus is back on the link they followed

#### Scenario: The question is over everything

- **WHEN** the question opens on a page with a heading pinned to the top
- **THEN** the question and the dimmed page cover the heading too
