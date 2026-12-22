## MODIFIED Requirements

### Requirement: See rows placed on a calendar

A table with a date column SHALL offer a calendar view showing each row on
the day its date falls on, and dragging a row's entry to another day SHALL
change that row's date to the day it was dropped on. Where the event has an
end, the move SHALL change the end by the same number of days, so the event
keeps its length, and SHALL keep any time of day the start or end holds. The
end is the column the page names, or, with none named, another date column
whose name says it is the end (end_date, ends_on, finish_date); any other date
SHALL stay as it is. Both dates SHALL be saved in one change; when the server
refuses it, neither SHALL move.

#### Scenario: Move an event to another day

- **WHEN** the user drags a task's calendar entry from the 3rd to the 5th
- **THEN** the task now shows on the 5th, and its date column reads the 5th

#### Scenario: An event keeps its length

- **WHEN** the user drags "Paint the shed", from the 21st to the 23rd, onto the 24th
- **THEN** it starts on the 24th and ends on the 26th

#### Scenario: A date that is not the end stays

- **WHEN** the user drags a bill dated the 3rd, with a warranty until next year, onto the 10th
- **THEN** the bill is dated the 10th, and its warranty still runs until next year

#### Scenario: A move whose end may not change

- **WHEN** the user may change a task's start but not its end, and drags it to another day
- **THEN** the server's words say why, and the task keeps both its dates
