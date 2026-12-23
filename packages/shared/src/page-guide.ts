// What an agent reads before it writes a page (the MCP tool page_guide), and the page it starts from. The starter is
// compiled and drawn by the tests, so what the guide teaches is what works.
import { LIST_PIECES } from './page'

// Typed as text: left to be inferred, the whole file would be written into the types an app's repository
// installs, and its import lines read as imports of those types (tools/pack-app-packages.mjs).
export const PAGE_STARTER: string = `import { Button, PageHeader, TableForm, TableList } from '@featherbase/ui-kit'
import { RowButton, useMe, usePageParam, useRows } from '@featherbase/sdk'

/** A date as the server keeps it, so many days from today. */
const day = (fromToday = 0) => new Date(Date.now() + fromToday * 86400000).toLocaleDateString('en-CA')
const daysLeft = (due: unknown) => (typeof due === 'string' && due ? Math.round((Date.parse(due.slice(0, 10)) - Date.parse(day())) / 86400000) : '')

export default function ToDo() {
  const me = useMe()
  const [mine, setMine] = usePageParam('mine')
  const dueThisWeek = useRows('Task', { where: [['status', '!=', 'Done'], ['due_on', '<=', day(7)]], columns: ['due_on'] })
  return (
    <div className="fb-stack">
      <PageHeader title="To Do" actions={<Button onClick={() => setMine(mine ? null : 'yes')}>{mine ? 'Everyone' : 'Only Mine'}</Button>} />
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr) 280px', alignItems: 'start' }}>
        <TableList
          plain
          table="Task"
          where={[['status', '!=', 'Done'], ...(mine && me ? [['assigned_to', '=', me.id] as const] : [])]}
          columns={['title', 'assigned_to', 'due_on']}
          sort={{ field: 'due_on', dir: 'asc' }}
          without={['bulk', 'views', 'filters', 'quick-filter', 'add-filter', 'status']}
          extraColumns={[{ label: 'Days Left', value: (row) => daysLeft(row.due_on) }]}
          rowActions={(row) => <RowButton table="Task" row={row} set={{ status: 'Done' }}>Mark Done</RowButton>}
        />
        <div className="fb-stack">
          <div className="fb-card"><div className="fb-card-body">
            <p className="fb-muted">Due This Week</p>
            <p id="week" style={{ fontSize: 32, lineHeight: '40px', fontWeight: 600 }}>{dueThisWeek.loading ? '…' : dueThisWeek.total}</p>
          </div></div>
          <TableForm table="Task" columns={['title', 'due_on']} set={{ status: 'Open', assigned_to: me?.id }} label="Add Task" />
        </div>
      </div>
    </div>
  )
}
`

/** The page a new page starts as: its heading and one line. */
export const blankPage = (title: string): string => {
  const component = title.replace(/[^A-Za-z0-9]+(.)?/g, (_gap, next: string | undefined) => (next ?? '').toUpperCase()).replace(/^[^A-Za-z]+/, '').replace(/^./, (first) => first.toUpperCase()) || 'Page'
  return `import { PageHeader } from '@featherbase/ui-kit'

export default function ${component}() {
  return (
    <div className="fb-stack">
      <PageHeader title=${JSON.stringify(title)} />
      <p className="fb-muted">This page is empty so far.</p>
    </div>
  )
}
`
}

export const PAGE_GUIDE: string = `# Writing a page

A page is one React component in one file (TypeScript and JSX). Save it as a draft with save_page: it opens at once, and nothing is built or deployed. Change it with edit_page: whoever has it open sees the change. Featherbase draws the sidebar; the page draws everything else, its heading included.

The file is the same file an app's page is. When the app is saved as code, the page goes into its folder unchanged. So:
- \`export default function Name() { … }\` is the component Featherbase draws.
- Import only from \`react\`, \`@featherbase/ui-kit\` and \`@featherbase/sdk\`. Any other import is refused.
- Helpers and smaller components go in the same file.

Work down this list and stop at the first that does the job:

1. The platform's list or form as it is: <TableList table="Task" />. Search, filters, saving, links and permissions come with it.
2. Minus: take pieces off it with \`without\`.
3. Plus: put your own columns and buttons in it.
4. Your own components, for a layout the list and form cannot give: a board, a calendar, one large number. They still read and save through the hooks below.

One page may mix all four.

## The platform's screens (@featherbase/ui-kit)

<PageHeader title="To Do" actions={…} /> is the page's heading. Every page starts with one. Buttons for the whole page go in \`actions\`; at most one is \`variant="primary"\`.

<TableList plain table="Task" /> is the platform's list. \`plain\` leaves out its own panel, since the page is one already.
- where={[['status', '!=', 'Done'], ['due_on', '<', today]]}: conditions the list always keeps, each [column, operator, value]. Operators: = != > < >= <= like, not like, in and not in (the value is a list), is blank, is not blank (the value is null).
- columns={['title', 'due_on']} and sort={{ field: 'due_on', dir: 'desc' }}: instead of the Table's own. created_at, created_by, updated_at and updated_by may be named.
- without={['bulk', 'views']}: the pieces to take off. The pieces: ${LIST_PIECES.join(', ')}. \`bulk\` is the tick boxes and the bulk edit bar.
- extraColumns={[{ label: 'Days Left', value: (row) => … }]}: columns of your own, after the Table's. \`value\` answers words or an element.
- rowActions={(row) => <RowButton table="Task" row={row} set={{ status: 'Done' }}>Mark Done</RowButton>}: buttons at the end of each row. Answer null for a row that gets none.

<TableForm table="Task" /> is the platform's form for a new row; row="T-0001" edits that one. columns={['title', 'due_on']} or without={['notes']} choose its fields, set={{ status: 'Open' }} gives a new row values it need not show, label="Add Task" names the button, onSaved={(row) => …} hears the save.

<RecordLink table="Task" rowId="T-0001" name="Fix the light" canOpen="ask" /> is a link to a record. Every record a page names is one, never plain text.

<Button>, <Chip>, <StatusPill>, <Notice>, <EmptyState>, <Card>, <Segmented>, <TextInput>, <Select> and the rest of the kit are there too. const toast = useToast() gives toast({ tone: 'positive', message: 'Saved' }); the other tone is 'negative'.

## Reading and saving (@featherbase/sdk)

- useRows('Task', { where, columns, sort: 'due_on desc', limit }) answers { rows, total, loading, error }. It reads again by itself when the Table's rows change, here or anywhere. At most \`limit\` rows, which is at most 500: \`total\` says how many there are.
- useRow('Task', id) answers { row, loading, error } for one row, with its sub-table rows.
- createRow('Task', values) and saveRow('Task', row, values) save through the platform, with every rule of the Table. \`row\` is the row as it was read, so a change someone made meanwhile is never overwritten. Both throw what the server refused: show error.message.
- <RowButton table row set> saves those values to the row, says "Saved" or what was refused, and is busy meanwhile. With onPress={(row) => …} in place of \`set\` the click is yours.
- useMe() answers { id, name } for the person looking, or null while it is read.
- usePageParam('mine') answers [value, set]: a choice kept in the page's address, so a reload or a shared link opens it the same.
- runAction('tickets/close', payload) and readFrom('tickets/queue', payload) run an installed app's own action or read.

Rows a person may not read never arrive. A save they may not make is refused by the server; your page shows what it said.

## Who may use it

A page gives nobody a right. Before staff use a published page, someone with a role that holds what the page does must be able to: read each Table it lists, create in each Table it adds to, write where it changes a row. A list that shows people needs read on Person too; without it a name reads "A row you cannot see". Try the page as an ordinary person, not only as an administrator.

A check in a page's code is a help to the person, not a rule: the server takes any row the person has the right to save. A rule that must hold goes on the Table, as a Server Script row (script_type "Document Event", ref_table, event "validate", enabled):
\`if (doc.person !== doc.created_by) featherbase.throw('You can record only your own attendance')\`
It sees the row being saved and nothing else. A rule about other rows, such as what was pressed before, needs an app's action.

## Look

Use the kit's components first. For layout, the look kit's classes are loaded: fb-stack (a column with gaps; fb-stack--tight, fb-stack--loose), fb-row (a wrapping row; fb-row--between), fb-grid (equal columns; fb-grid--2), fb-card with fb-card-body and fb-card-title, fb-muted, fb-subtle, fb-push. For anything else write style={{ … }} with the platform's colours: var(--color-ink), var(--color-ink-muted), var(--color-surface), var(--color-action), var(--color-positive), var(--color-caution), var(--color-negative). They follow light and dark by themselves.

Tailwind classes are not there: a class the platform's own screens do not happen to use does nothing.

House rules: fills and shadows, not lines or borders. Content fills the width; no max-width on the page. Headings, column headers and buttons are in Title Case. Colour has a meaning: red is an error or below target, amber is near, green is met, blue is the one action colour. Dates read 15-Jul-2026. Desktop first, at 1280 px wide.

## Getting it right

- save_page refuses a file that does not compile, an import it may not make and a Table that is not there, with one line per mistake. Nothing is saved until all are fixed.
- A mistake that only shows when the page runs is kept: after a change, ask the person to look, then read get_page for \`problem\`.
- Hooks follow React's rules: call them at the top of a component, never inside a condition or a loop.
- Make up no names: list_tables and describe_table say which Tables and columns there are.

## A page to start from

A to-do page for a Table "Task" with title, status (Open, Done), assigned_to (a person) and due_on:

${PAGE_STARTER}`
