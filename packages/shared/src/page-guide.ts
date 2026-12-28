import { LIST_PIECES } from './page-html'

// #1410: what an agent reads before it writes a page (the MCP's page_guide). The starter is itself checked by the
// tests, so the guide cannot teach a tag the check refuses.

/** A whole page that works, over a Table "Task" with title, status, priority, assigned_to and due_on. */
export const PAGE_STARTER = `<style>
  .tasks { display: grid; gap: 16px; grid-template-columns: minmax(0, 1fr) 280px; align-items: start; }
  .due-count { font-size: 32px; line-height: 40px; font-weight: 600; }
</style>

<button data-header id="mine">Only Mine</button>

<div class="tasks">
  <fb-list table="Task" where="status != Done" columns="title, assigned_to, due_on" sort="due_on asc"
    without="bulk, views, filters, quick-filter, add-filter, status">
    <fb-column label="Days Left" value="daysLeft"></fb-column>
    <fb-action label="Mark Done" set="status = Done"></fb-action>
  </fb-list>
  <div class="fb-stack">
    <div class="fb-card"><div class="fb-card-body">
      <p class="fb-muted">Due This Week</p>
      <p class="due-count" id="week">…</p>
    </div></div>
    <fb-form table="Task" columns="title, due_on" set="status = Open, assigned_to = me" label="Add Task"></fb-form>
  </div>
</div>

<script type="module">
  window.daysLeft = (row) => row.due_on ? Math.round((new Date(row.due_on.slice(0, 10)) - new Date(fb.today)) / 86400000) : ''

  const weekAhead = new Date(Date.parse(fb.today) + 7 * 86400000).toISOString().slice(0, 10)
  async function count() {
    const rows = await fb.list('Task', { where: 'status != Done and due_on <= ' + weekAhead, columns: ['due_on'] })
    document.getElementById('week').textContent = rows.total
  }
  await count()
  fb.onChange('Task', count)

  const list = document.querySelector('fb-list'), mine = document.getElementById('mine')
  mine.onclick = () => {
    const on = fb.param('mine') !== 'yes'
    fb.setParam('mine', on ? 'yes' : null)
    show()
  }
  function show() {
    const on = fb.param('mine') === 'yes'
    list.setAttribute('where', on ? 'status != Done and assigned_to = me' : 'status != Done')
    mine.textContent = on ? 'Everyone' : 'Only Mine'
  }
  show()
</script>`

export const PAGE_GUIDE = `# Writing a page

A page is one HTML file. Featherbase draws the sidebar and the page's heading (its title); you write what goes below. It is saved as a draft with save_page, opens at once, and nothing is built or deployed. Change it with edit_page: whoever has it open sees the change.

Work down this list and stop at the first that does the job:

1. The platform's list or form as it is: <fb-list table="Task"></fb-list>. Search, filters, saving, links and permissions come with it.
2. Minus: take pieces off it with \`without\`.
3. Plus: put your own columns and buttons in it.
4. Your own HTML, CSS and script, for a layout the list and form cannot give: a board, a calendar, one large number. It still reads, saves and runs actions through \`fb\`.

One page may mix all four.

## Tags

<fb-list table="Task"> is the platform's list.
- where="status != Done and due_on < today": conditions the list always keeps. Operators: = != > < >= <= like, not like, in (a, b), not in, is blank, is not blank. \`me\` is the person looking, \`today\` is today. Quote a value that holds "and".
- columns="title, due_on" and sort="due_on desc": instead of the Table's own.
- without="bulk, views": the pieces to take off. The pieces: ${LIST_PIECES.join(', ')}. \`bulk\` is the tick boxes and the bulk edit bar, \`tags\` each row's tags and Quick Filter's list of them. only="search" keeps just those named.
- Inside it, <fb-action label="Mark Done" set="status = Done" when="status != Done"> is a button on each row that saves those values. With no \`set\` it fires \`fb-action\` on the page, with event.detail.name and event.detail.row, for your script. \`primary\` makes it blue.
- Inside it, <fb-column label="Days Left" value="daysLeft"> is a column of your own: window.daysLeft = (row) => words, or an element.

<fb-form table="Task"> is the platform's form for a new row; row="T-0001" edits that one. columns="title, due_on" or without="notes" choose its fields, set="status = Open" gives a new row values it need not show, label="Add Task" names the button. After a save it fires \`fb-saved\` with event.detail.row.

<fb-record table="Task" row="T-0001">Fix the light</fb-record> is a link to a record. Every record you name on a page is one.

<button data-header data-primary>New Task</button> is drawn by Featherbase in the page's header. Its click is yours. At most one is primary.

Settings can be changed by script at any time: list.setAttribute('where', …) draws the list again.

## Script

Write <script type="module">. \`fb\` is there:
- await fb.list('Task', { where: 'status = Open', columns: ['title'], sort: 'due_on desc', limit: 500 }) answers an array of rows. Without columns, every column. 500 is the most one call gives: rows.total says how many there are.
- await fb.get('Task', id), fb.create('Task', values), fb.save('Task', row, values). Give fb.save the row as you read it: it is refused if someone else changed the row since. A refusal throws; its message is fit to show.
- await fb.run('tickets/close', payload) and fb.read('tickets/queue', payload): an installed app's own action or read. Each answers exactly what the app returned. Anything that must change several rows together belongs in one of these, not in a page.
- fb.open('Task', id), fb.openPage('other-page'), fb.toast('Saved').
- fb.onChange('Task', refresh): rows changed, here or by someone else.
- fb.param('view') and fb.setParam('view', 'board'): a choice kept in the address.
- fb.me and fb.today.

- await fb.api.get('/api/…'), and post, patch, put, delete: anything else the server offers.

The page runs as the person looking, with their sign-in: it can do what they may, and a refusal is theirs. It may load a library (<script src="https://…">) when the kit has nothing for the job, such as an unusual chart. Put a row's values in the page with textContent, never as HTML: they were typed by someone else, and your page runs as whoever opens it.

## Who may use it

A page gives nobody a right. Before staff use a published page, someone with a role that holds what the page does must be able to: read each Table it lists, create in each Table it adds to, write where it changes a row. A list that shows people needs read on Person too; without it a name reads "A row you cannot see". Try the page as an ordinary person, not only as an administrator.

A check in a page's script is a help to the person, not a rule: the server takes any row the person has the right to save. A rule that must hold goes on the Table, as a Server Script row (script_type "Document Event", ref_table, event "validate", enabled):
\`if (doc.person !== doc.created_by) featherbase.throw('You can record only your own attendance')\`
It sees the row being saved and nothing else. A rule about other rows, such as what was pressed before, needs an app's action.

## Look

Use Featherbase's classes, all starting fb-: fb-card, fb-stack, fb-row, fb-grid, fb-toolbar, fb-button (fb-button--primary), fb-input, fb-select, fb-segmented, fb-tabs, fb-table, fb-chip (fb-chip--green, --amber, --red), fb-pill, fb-headline, fb-label, fb-muted, fb-empty, fb-notice, fb-icon. fbLook.inr(1234567) writes ₹12.35 L, fbLook.exact(…) every rupee, fbLook.date('2026-12-01') 01-Dec-2026.
- Your own CSS is for layout: grid, flex, gap, width. No colours of your own: var(--color-ink), var(--color-ink-muted), var(--color-action), var(--color-fill), var(--radius-card).
- Fills and space, not lines. Headings and buttons in Title Case. One primary button. Colour only where it means something.
- Say what an empty list means and what to do next. Draw for a 1280 px window.

## After saving

Ask the person to look. get_page then answers \`problem\`: the first thing that went wrong when they opened it.

## A page to start from

\`\`\`html
${PAGE_STARTER}
\`\`\`
`
