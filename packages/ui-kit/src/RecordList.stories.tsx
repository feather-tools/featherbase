import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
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
/** Every list can show only part of itself, by whatever it can be grouped by: a page declares nothing for it. */
export const ShowOnlyOneStage: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), all = canvas.getAllByTestId('row').length
    await userEvent.click(canvas.getByRole('button', { name: 'Filter' }))
    await userEvent.click(canvas.getByRole('menuitem', { name: /^Doing/ }))
    await expect(canvas.getByTestId('filters')).toHaveTextContent('Stage: Doing')
    await expect(canvas.getAllByTestId('row').length).toBeLessThan(all)
    await userEvent.click(canvas.getByRole('button', { name: 'Remove Stage filter' }))
    await expect(canvas.getAllByTestId('row')).toHaveLength(all)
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
