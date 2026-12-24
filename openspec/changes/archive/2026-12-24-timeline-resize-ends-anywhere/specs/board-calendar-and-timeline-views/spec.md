## MODIFIED Requirements

### Requirement: See rows as a timeline

A table with two date columns SHALL offer a timeline (Gantt) view, drawing
each row as a bar from its first date to its second; dragging a bar's end
SHALL change that row's second date to match, wherever the pointer lets go.

#### Scenario: Resize a bar

- **WHEN** the user drags the end of a task's bar three days later
- **THEN** the bar now reaches that day, and the task's end date moves with
  it

#### Scenario: Letting go outside the timeline

- **WHEN** the user drags the end of a bar three days later and lets go below the timeline
- **THEN** the task's end date is three days later, and the bar follows the pointer no more
