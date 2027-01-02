import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState, type ReactNode } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { Card } from './Card'
import { cx } from './cx'
import { Indicator } from './Indicator'
import { Inbox } from './icons'
import { RecordLink } from './RecordLink'
import { RecordList } from './record-list/RecordList'
import { ChangeSaid, useChanges } from './record-list/changes'
import { ChangeButton, IconButton, smallButtonClasses } from './record-list/parts'
import { ChoiceMenu, anchorOf } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'
import { X } from './icons'
import { ToastProvider } from './Toast'
import { fmtColumn } from './TableLook'
import { groupedBy, noGroups } from './record-list/groupings'
import type { RecordColumn } from './record-list/types'

interface Job { row_id: string; title: string; stage: string; yard: string }
const STAGES = ['Open', 'Doing', 'Done']
const JOBS: Job[] = [
  { row_id: 'JOB-1', title: 'Paint the fence', stage: 'Open', yard: 'North yard' },
  { row_id: 'JOB-2', title: 'Fix the gate', stage: 'Doing', yard: 'North yard' },
  { row_id: 'JOB-3', title: 'Sweep the yard', stage: 'Open', yard: 'South yard' },
  { row_id: 'JOB-4', title: 'Oil the hinges', stage: 'Done', yard: 'South yard' },
]
const title = (job: Job) => <span className="block min-w-0 truncate [&_a]:text-ink"><RecordLink table="planner.job" rowId={job.row_id} name={job.title} onNavigate={() => undefined} /></span>

function JobsPage({ acts = false, whenGone }: { /** Whether the page has something to do with picked rows. */ acts?: boolean; /** What happens once the open job leaves the list. */ whenGone?: 'close' }) {
  const [jobs, setJobs] = useState(JOBS), [menu, setMenu] = useState<{ job: Job; at: Anchor } | null>(null)
  const { said, run, undo } = useChanges()
  const setStage = (job: Job, stage: string) => {
    const to = (stage: string) => setJobs((all) => all.map((j) => (j.row_id === job.row_id ? { ...j, stage } : j)))
    void run(async () => { to(stage); return { words: `"${job.title}" is ${stage}`, undo: async () => to(job.stage) } })
  }
  return (
    <div className="flex h-[32rem] flex-col">
      <RecordList<Job> name="jobs" table="planner.job" label="Jobs" icon={<Inbox size={17} aria-hidden />} rows={jobs} nameOf={(job) => job.title}
        columns={[
          { name: 'title', label: 'Job', sort: (job) => job.title, cell: title },
          { name: 'yard', label: 'Yard', width: '9rem', shows: (room) => room.width > 500, sort: (job) => job.yard, cell: (job) => job.yard },
          { name: 'stage', label: 'Stage', width: '8rem', sort: (job) => STAGES.indexOf(job.stage), cell: (job) => <ChangeButton label={`Stage of ${job.title}`} menu="menu" onOpen={(from) => setMenu({ job, at: anchorOf(from) })}><Indicator value={job.stage} label={job.stage} /></ChangeButton> },
        ]}
        groupings={[{ name: 'stage', label: 'Stage', drop: (job, group) => setStage(job, String(group.value)),
          groups: (rows, { board }) => STAGES.map((stage) => ({ key: stage, title: stage, value: stage, rows: rows.filter((job) => job.stage === stage) })).filter((group) => board || group.rows.length) },
        { name: 'none', label: 'None', groups: (rows) => [{ key: 'all', title: '', rows }] }]}
        search={(job) => [job.row_id, job.title, job.yard]} picked={acts ? ({ rows }) => <button type="button" className={smallButtonClasses()} onClick={() => setJobs((all) => all.filter((job) => !rows.includes(job)))}>Archive</button> : undefined} settled={said} empty={{ title: 'No jobs', body: 'Add the first one.' }} whenGone={whenGone}
        card={(job) => <span className="grid min-w-0 flex-1 gap-1">{title(job)}<span className="text-xs text-ink-muted">{job.yard}</span></span>}
        record={(job, at) => <div className="grid gap-3 p-5"><div className="flex items-center justify-between"><h2 className="text-lg font-semibold">{job.title}</h2><IconButton label="Close" onClick={at.close}><X size={16} aria-hidden /></IconButton></div><p>{job.yard}</p><button type="button" className={cx(smallButtonClasses(), 'justify-self-start')} onClick={() => setJobs((all) => all.filter((j) => j !== job))}>Archive This Job</button></div>} />
      <ChangeSaid said={said} onUndo={() => void undo()} />
      {menu && <ChoiceMenu anchor={menu.at} label="Stage" options={STAGES.map((label) => ({ label, on: label === menu.job.stage }))} onPick={(stage) => { setMenu(null); setStage(menu.job, stage) }} onClose={() => setMenu(null)} />}
    </div>
  )
}

/**
 * One list for every Table and every app: a table, a board or cards, in groups, with the open record beside it.
 *
 * ```
 * <RecordList table="planner.job" />
 * ```
 *
 * is a whole list: the Table's own columns, its choices, links and yes/no columns to group by, changes in the row with
 * Undo, and a panel for the open record. A page adds only what is its own, such as `start`, `card`, `record`, `header`,
 * `picked` (what can be done to several rows) or `onDrop` (something to ask before a drop is saved).
 *
 * A page that has its rows already gives them, with the pieces to draw them by, as here. `columns`, `card` and
 * `record` are told how much room there is. A grouping says its own groups and what a drop on one does.
 *
 * - One click opens a record beside the list, two give it the whole page. The arrows step, Escape goes back a step, `/`
 *   searches. When the open record leaves the list, the next one opens. With `whenGone="close"` it closes instead, for a
 *   page where it is easy to act on the wrong record, such as one that gives access.
 * - `name` is which list this is. How a person leaves it is kept for them under that name: the layout, the group, the
 *   sort, whether a record opens beside it, and how wide. What they have not chosen follows the site's default for the
 *   page, then `start`. `header` is given `toDefault`, which lets go of their choices.
 * - `place` and `onMove` are for a page that keeps what is open in its own address.
 * - `record={false}`: rows that open nothing, for a list that is one thing among others on a page. It is as tall as its
 *   rows. Left without `table` too, it asks the server nothing about a Table the person may not read.
 * - Figures: a column's `total` is shown for each group, and in a last row named by `totalRow`. Columns with the same
 *   `over` share a heading. `holdsFirst` is the least width of the first column: with it the table scrolls sideways where
 *   its columns need more room than there is, and that one stays.
 * - `aside`: something is open inside the open record, as in a list within a list; this one steps aside.
 */
const meta = { title: 'Platform/RecordList', component: RecordList, tags: ['autodocs'], render: () => <JobsPage />, decorators: [(Story) => <ToastProvider><Story /></ToastProvider>] } satisfies Meta<typeof RecordList>
export default meta
// Most stories draw a made-up page of jobs around the list.
type Story = StoryObj

export const Table: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Stage of Fix the gate' }))
    await userEvent.click(canvas.getByRole('menuitem', { name: 'Done' }))
    await expect(canvas.getByTestId('said')).toHaveTextContent('"Fix the gate" is Done')
    await userEvent.click(canvas.getByTestId('undo'))
    await expect(canvas.getByRole('button', { name: 'Stage of Fix the gate' })).toHaveTextContent('Doing')
  },
}
export const Board: Story = { play: async ({ canvasElement }) => { await userEvent.click(within(canvasElement).getByTestId('layout-board')); await expect(within(canvasElement).getAllByTestId('lane')).toHaveLength(3) } }
export const Cards: Story = { play: async ({ canvasElement }) => { await userEvent.click(within(canvasElement).getByTestId('layout-cards')); await expect(within(canvasElement).getByTestId('beside-cards')).toHaveTextContent('Paint the fence') } }
/** Cards on a page that acts on picked rows: a box on each, Shift for a range, and the sort the headings have. */
export const PickAndSortCards: Story = {
  render: () => <JobsPage acts />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), user = userEvent.setup()
    await user.click(canvas.getByTestId('layout-cards'))
    await user.click(canvas.getByRole('button', { name: /^Sort/ }))
    await user.click(canvas.getByRole('menuitem', { name: 'Job' }))
    await user.click(canvas.getByRole('checkbox', { name: 'Select Paint the fence' }))
    await user.keyboard('{Shift>}')
    await user.click(canvas.getByRole('checkbox', { name: 'Select Oil the hinges' }))
    await user.keyboard('{/Shift}')
    await expect(canvas.getByTestId('selection-bar')).toHaveTextContent('4 selected')
  },
}
/** The open job is archived: the next one opens, ready to be worked through. */
export const NextOpensWhenGone: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), user = userEvent.setup()
    await user.click(canvas.getByTestId('layout-table'))
    await user.click(canvas.getAllByTestId('row')[0]!)
    await user.click(canvas.getByRole('button', { name: 'Archive This Job' }))
    await expect(within(canvas.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Sweep the yard')
  },
}
/** The same with `whenGone="close"`: the panel closes, and the keyboard goes on from the list. */
export const ClosesWhenGone: Story = {
  render: () => <JobsPage whenGone="close" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), user = userEvent.setup()
    await user.click(canvas.getByTestId('layout-table'))
    await user.click(canvas.getAllByTestId('row')[0]!)
    await user.click(canvas.getByRole('button', { name: 'Archive This Job' }))
    await expect(canvas.queryByTestId('beside')).toBeNull()
    await expect(canvas.getAllByTestId('row')).toHaveLength(3)
    const list = canvas.getByTestId('record-list')
    await expect(list).toHaveFocus()
    await user.tab()
    await expect(list.contains(document.activeElement) && document.activeElement !== list).toBe(true)
  },
}
/** One card among others on a page: search, sort and groups, and no record beside it. */
export const NoRecordBesideIt: Story = {
  render: () => (
    <div className="flex flex-col gap-4 bg-canvas p-4">
      <Card title="Another card"><p className="m-0 p-4 text-sm">Something else on the page.</p></Card>
      <Card className="overflow-hidden">
        <RecordList<Job> name="jobs-given" record={false} inner label="Jobs given" rows={JOBS} nameOf={(job) => job.title} search={(job) => [job.title, job.yard]}
          columns={[{ name: 'title', label: 'Job', sort: (job) => job.title, cell: title }, { name: 'yard', label: 'Yard', sort: (job) => job.yard, cell: (job) => job.yard }]}
          card={(job) => title(job)} empty={{ title: 'No jobs', body: 'Nothing is given yet.' }} />
      </Card>
      <Card title="One more"><p className="m-0 p-4 text-sm">It follows the last row.</p></Card>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), rows = canvas.getAllByTestId('row')
    await userEvent.click(rows[1]!)
    await expect(canvas.queryByTestId('beside')).toBeNull()
    // Every row is in view, and the list ends with the last of them.
    const list = canvas.getByTestId('record-list').getBoundingClientRect(), last = rows.at(-1)!.getBoundingClientRect()
    await expect(Math.abs(list.bottom - last.bottom)).toBeLessThan(2)
  },
}

interface Figure { row_id: string; title: string; yard: string; hours: [planned: number, worked: number]; cost: [planned: number, spent: number] }
const WORK = ['Paint the fence', 'Fix the gate', 'Sweep the yard', 'Oil the hinges', 'Mend the roof of the long shed by the road', 'Clear the drain']
const FIGURES: Figure[] = ['North yard', 'South yard', 'East yard'].flatMap((yard, y) => WORK.map((title, i): Figure => {
  const planned = 40 + ((y * 7 + i * 13) % 60), worked = Math.round(planned * (0.8 + ((y * 3 + i * 5) % 7) / 20))
  return { row_id: `WORK-${y * WORK.length + i + 1}`, title, yard, hours: [planned, worked], cost: [planned * 4100, worked * 4350] }
}))
/** Target, actual, share and gap of one pair of figures, for a row or for several together. */
function pair(name: 'hours' | 'cost', over: string, kind: 'count' | 'money'): RecordColumn<Figure>[] {
  const sum = (rows: Figure[], i: 0 | 1) => rows.reduce((all, row) => all + row[name][i], 0)
  const share = (rows: Figure[]) => { const met = Math.round((sum(rows, 1) / sum(rows, 0)) * 1000) / 10; return <span className={met >= 100 ? 'text-positive' : met >= 90 ? 'text-caution' : 'text-negative'}>{fmtColumn('percent', met)}</span> }
  const gap = (rows: Figure[]) => fmtColumn(kind, sum(rows, 1) - sum(rows, 0))
  const column = (label: string, kind: RecordColumn<Figure>['kind'], says: (rows: Figure[]) => ReactNode, sort: (row: Figure) => number): RecordColumn<Figure> =>
    ({ name: `${name}-${label}`, label, over, kind, width: '6.5rem', sort, cell: (row) => says([row]), total: says })
  return [column('Target', kind, (rows) => fmtColumn(kind, sum(rows, 0)), (row) => row[name][0]), column('Actual', kind, (rows) => fmtColumn(kind, sum(rows, 1)), (row) => row[name][1]),
    column('Ach%', 'percent', share, (row) => row[name][1] / row[name][0]), column('Gap', kind, gap, (row) => row[name][1] - row[name][0])]
}
function FiguresPage({ width }: { width?: number }) {
  return (
    <div className="flex flex-col" style={{ width, height: 512 }}>
      <RecordList<Figure> name="figures" table="planner.job" label="Work" icon={<Inbox size={17} aria-hidden />} rows={FIGURES} nameOf={(row) => row.title} search={(row) => [row.title, row.yard]}
        columns={[{ name: 'title', label: 'Job', sort: (row) => row.title, cell: (row) => <span className="block min-w-0 truncate [&_a]:text-ink"><RecordLink table="planner.job" rowId={row.row_id} name={row.title} onNavigate={() => undefined} /></span> }, ...pair('hours', 'Hours', 'count'), ...pair('cost', 'Cost', 'money')]}
        groupings={[groupedBy({ name: 'yard', label: 'Yard', by: (row) => row.yard }), noGroups()]} totalRow="Total" holdsFirst="14rem" start={{ beside: false }}
        picked={({ rows }) => <button type="button" className={smallButtonClasses()}>Accept {rows.length}</button>}
        card={(row) => row.title} record={(row, at) => <div className="flex items-center justify-between p-5"><h2 className="text-lg font-semibold">{row.title}</h2><IconButton label="Close" onClick={at.close}><X size={16} aria-hidden /></IconButton></div>} empty={{ title: 'No work', body: 'Nothing is planned yet.' }} />
    </div>
  )
}
/** A table of figures with room for all of it: a heading over each four columns, totals in the bands and at the end. */
export const Figures: Story = {
  render: () => <FiguresPage />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), table = canvas.getByTestId('table'), scroller = table.parentElement!
    await expect(scroller.scrollWidth).toBe(scroller.clientWidth)
    // Each total is under its own column, and the last row is in sight though the list goes on below.
    const right = (cell: Element) => cell.getBoundingClientRect().right
    const figures = [canvas.getAllByTestId('row')[0]!, canvas.getAllByTestId('group-totals')[0]!, canvas.getByTestId('total-row')].map((row) => [...row.querySelectorAll('td')].slice(-8).map(right))
    await expect(figures[1]).toEqual(figures[0])
    await expect(figures[2]).toEqual(figures[0])
    await expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight)
    await expect(Math.abs(canvas.getByTestId('total-row').getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom)).toBeLessThan(2)
  },
}
/** The same work as a grid: yards down, and in each box the share of its hours that is done. One yard is without the last job, so one box is empty. */
export const AsAGrid: Story = {
  render: () => {
    const share = (rows: Figure[]) => Math.round((rows.reduce((all, row) => all + row.hours[1], 0) / rows.reduce((all, row) => all + row.hours[0], 0)) * 100)
    return <div className="flex flex-col" style={{ height: 420 }}>
      <RecordList<Figure> name="figures-grid" label="Work" rows={FIGURES.slice(0, -1)} nameOf={(row) => row.title} columns={[{ name: 'title', label: 'Job', cell: (row) => row.title }]} record={false} start={{ layout: 'grid' }} closeRows
        grid={{ down: { label: 'Yard', by: (row) => row.yard }, across: { label: 'Job', by: (row) => row.title }, total: 'All', says: (rows) => `${share(rows)}%`, tone: (rows) => (share(rows) >= 100 ? 'positive' : share(rows) >= 90 ? 'caution' : 'negative') }}
        card={(row) => row.title} empty={{ title: 'No work', body: 'Nothing is planned yet.' }} />
    </div>
  },
  play: async ({ canvasElement }) => {
    const grid = within(within(canvasElement).getByTestId('grid')), boxes = grid.getAllByTestId('box'), fill = (box: HTMLElement) => getComputedStyle(box.firstElementChild!).backgroundColor
    // A box with a tone has a colour; one with no rows has none.
    await expect(fill(boxes.find((each) => each.dataset.tone)!)).not.toBe(fill(boxes.find((each) => !each.dataset.tone)!))
  },
}
/** Less room than the columns need: the rest scrolls sideways, and the box, the star and the name stay. */
export const FiguresInLittleRoom: Story = {
  render: () => <FiguresPage width={720} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), user = userEvent.setup(), scroller = canvas.getByTestId('table').parentElement!
    const row = canvas.getAllByTestId('row')[1]!, stays = [...row.children].slice(0, 3), left = (cell: Element) => cell.getBoundingClientRect().left
    const before = stays.map(left), first = canvas.getAllByTestId('row')[0]!.getBoundingClientRect().top
    await expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth)
    scroller.scrollLeft = 300
    await new Promise((done) => setTimeout(done, 50))
    await expect(stays.map(left)).toEqual(before)
    await expect(left(row.children[3]!)).toBeLessThan(before[2]! + 224)
    // What is under the name does not show through it.
    const at = stays[2]!.getBoundingClientRect()
    await expect(stays[2]!.contains(document.elementFromPoint(at.right - 4, at.top + at.height / 2))).toBe(true)
    await expect(getComputedStyle(stays[2]!).backgroundColor).toBe(getComputedStyle(canvas.getByTestId('record-list')).backgroundColor)
    // Picked rows: what can be done to them is in sight, and no row has moved.
    await user.click(canvas.getAllByRole('checkbox', { name: 'Select Fix the gate' })[0]!)
    const bar = canvas.getByTestId('selection-bar').getBoundingClientRect(), room = scroller.getBoundingClientRect()
    await expect(bar.left).toBeGreaterThanOrEqual(room.left)
    await expect(bar.right).toBeLessThanOrEqual(room.right)
    await expect(Math.abs(canvas.getAllByTestId('row')[0]!.getBoundingClientRect().top - first)).toBeLessThan(1)
  },
}
