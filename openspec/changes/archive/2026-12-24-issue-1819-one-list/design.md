## Context

Two apps have the same list written twice, about 1,000 lines each, and tested against numbered promises. The Admin's list, board and record pane are separate components. This change makes the apps' list the platform's.

```mermaid
flowchart LR
  T[A Table's description and rows] --> P[Plain list]
  A[An app's own rows, columns, groups, record] --> L
  P -->|the same pieces| L[RecordList]
  C[This person's choices] --> O[How it opens]
  D[The site's default for the page] --> O
  O --> L
  L --> X[Table, Board, Cards] & R[The record beside, or on the whole page]
```

## Decisions

### 1. One component, and a plain list is only its default pieces

`RecordList` draws from *pieces*: rows, columns, groups, a card, a record. Given only a Table, it makes those pieces from the Table's description. An app replaces any of them and keeps the rest.

Rejected: a plain component and a separate one for apps. That is how the platform came to have two lists that drift apart.

### 2. The app gives groups, not a way to group

A grouping is a function from the rows to the groups to draw, in order. The list never works out what belongs together. So an app can split its rows into "to do" and "finished", put its own statuses in its own order, or group by day, and the list needs no option for any of it.

Rejected: naming a column and options for order, empty groups and finished rows. Both apps would have needed several options each, and one more for every new case.

This is also what lets the server count groups later: a grouping may then say how many rows a group has and how to get more of them.

### 3. The address belongs to the page

The list says "this is now open, in this layout" and the page decides what its address says. A page that says nothing has no address for what is open yet: the list keeps it while the page is there. An app that already has links in people's messages keeps them working.

Rejected: the list always writing the address. Every link ever shared to an app would have changed.

### 4. Four sources for how a list opens, kept apart

In order: this person's last choice on this page, the site's default for the page, the app's start, the plain start. Each setting (layout, group, sort, record beside or not, widths) is settled by itself. They are never copied into one another, so a changed default reaches everyone who has not chosen, and clearing a person's choices takes them back to it. A link comes before all four, and is shown without being kept. The list waits for none of them: it is drawn with what the browser last had, else the app's start, and an answer that comes once the person has begun waits for the next time. That is the platform's rule for remembered choices (#1800), and the site's default is read under the same one.

Rejected: saving the whole view when a person changes one part. A person who once sorted a list would never see a new default layout.

### 5. A page's default is a Table's default with a page's name

The Admin already keeps a default view for each Table, with who set it and Undo. A default for one page of an app is the same thing with the page named, so it has the same history, the same Undo and the same rule on who may set it.

Rejected: a store of its own. There would be two places to look for how a list opens.

Group and sort names on an app's page are the app's words, not always columns, so they are not checked against the Table. A name the page no longer has is passed over. A plain list that goes by its Table's name has no words of its own, so a default for it that names a column it does not have is refused.

### 6. What the second app needed is in the list, not in options of its own

Moving the second app over asked for three things: a form in the open record's place (`instead`), a list that waits while somebody writes (`writing`), and rows that only a search reaches (`rows` as a function). Its other differences are its own columns, groups and words, and needed nothing.

## How the next steps fit

| Next step | Where it goes |
|---|---|
| The server counts groups and sends their first rows | `RecordGroup` gets `count` and `more`. The list already draws a group's own count, and asks the grouping for its rows. |
| Filters and saved views | They narrow `rows` before the list sees them, as search in a list does now. Their controls go in the header's `controls`, and a saved view is another source in decision 4, above the person's last choice. |
| Choosing columns | The plain list picks the columns. The person's choice of them is one more setting in decision 4. |
| Past 500 rows | The server counts, searches and pages a plain list. This comes before the Admin uses the list. Only the search and the count of a group rely on having all rows today. A list that is given its rows by its page draws them all, however many. |
| Changing many rows at once | `picked` draws the bar over the heading. The plain list gives it the Admin's own bar. |
| The setting screen for a page's default | It reads and saves what decision 5 describes. The list already opens by it. |
| An address for a plain list | `place` and `onMove`, given by the platform in place of a page. |
| The Admin | Its list page becomes `<RecordList table={…} />` with the pieces above turned on, and its record pane becomes the plain right side. |

## Risks

- The list reads all of a plain Table's rows, up to 500, and says so past that. A longer Table needs the next step.
- An app's stylesheet stands above the kit's, so an app's plain class wins over a kit class for small screens or a hover. In the list, what differs on a phone is chosen in code, and hover colours are important.
- An app that keeps its own search or keys on the same page must leave them out: the list listens for arrows, Enter, Escape and `/`.
