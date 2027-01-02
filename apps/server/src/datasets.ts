// #1977: the Dataset Table, one row per dataset an installed app declares,
// both kinds. The row holds when the dataset loads, which a System Manager
// chooses (controllers/dataset.ts), and how its last try ended, which the
// loader writes. `chosen` tells a choice from the app's suggestion, so an
// update of the app may change a suggestion and never a choice.
import { sql } from './db'
import { DAILY_RUNS_AT, nextDailyRun } from './jobs'
import { datasetKey } from './dataset-snapshot'
import type { DatasetDeclaration } from './app-datasets'

export const LOADS = ['By Hand', 'Every Hour', 'Every 4 Hours', 'Daily'] as const
export type Loads = (typeof LOADS)[number]
const SUGGESTED: Record<NonNullable<DatasetDeclaration['loads']>, Loads> = {
  by_hand: 'By Hand', hourly: 'Every Hour', every_4_hours: 'Every 4 Hours', daily: 'Daily',
}
const HOUR = 60 * 60_000
const EVERY: Partial<Record<Loads, number>> = { 'Every Hour': HOUR, 'Every 4 Hours': 4 * HOUR }

/** When a dataset loads until somebody chooses: its app's suggestion, or what
 *  its kind always did. A set loads as one, by the clock if any of it did. */
function suggested(dataset: DatasetDeclaration, set: readonly DatasetDeclaration[]): { loads: Loads; runs_at: string } {
  return {
    loads: dataset.loads ? SUGGESTED[dataset.loads] : set.some((d) => d.store === 'json') ? 'Every 4 Hours' : 'By Hand',
    runs_at: dataset.loadsAt ?? DAILY_RUNS_AT,
  }
}

/** The next time the clock loads it: none by hand; a daily one at its time of
 *  day; any other a whole number of intervals after `last`, skipping times missed. */
export async function nextLoad(loads: Loads, runsAt: string, last: Date = new Date()): Promise<Date | null> {
  if (loads === 'Daily') return nextDailyRun(runsAt)
  const every = EVERY[loads]
  if (!every) return null
  const missed = Math.max(0, Math.floor((Date.now() - last.getTime()) / every))
  return new Date(last.getTime() + (missed + 1) * every)
}

const words = (name: string) => name.split('_').filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')

/** Keep the rows in step with what the app declares, in the caller's install
 *  or upgrade transaction. Before the app's copies are made. */
export async function syncDatasetRows(app: string, appTitle: string, datasets: readonly DatasetDeclaration[] = []): Promise<void> {
  const keys = datasets.map((d) => datasetKey(app, d.name))
  await sql`delete from dataset where app = ${app} and row_id <> all(${keys})`
  for (const dataset of datasets) {
    const key = datasetKey(app, dataset.name)
    const about = { app_title: appTitle, title: words(dataset.name), data_source: dataset.source, kept_as: dataset.store === 'table' ? 'Table' : 'JSON', new_run_check: Boolean(dataset.runKey), switches_with: dataset.set ?? null }
    const schedule = suggested(dataset, dataset.set ? datasets.filter((d) => d.set === dataset.set) : [dataset])
    const [have] = await sql`select chosen, loads, runs_at, kept_as from dataset where row_id = ${key}`
    if (!have) {
      await sql`insert into dataset ${sql({ row_id: key, app, ...about, ...schedule, next_load_at: await nextLoad(schedule.loads, schedule.runs_at) })}`
      continue
    }
    const moves = !have.chosen && (have.loads !== schedule.loads || have.runs_at !== schedule.runs_at)
    // Kept another way, it starts with nothing loaded.
    const empty = have.kept_as !== about.kept_as ? NOTHING_LOADED : {}
    await sql`update dataset set ${sql({ ...about, ...empty, ...(moves ? { ...schedule, next_load_at: await nextLoad(schedule.loads, schedule.runs_at) } : {}) })}, updated_at = now()
      where row_id = ${key}`
  }
  // #2031: a set loads at one time: what a System Manager chose for any of it,
  // and else the earliest, so one that joins it does not load it twice.
  await sql`update dataset d set loads = c.loads, runs_at = c.runs_at, next_load_at = c.next_load_at, chosen = c.chosen
    from (select distinct on (switches_with) switches_with, loads, runs_at, next_load_at, chosen from dataset
      where app = ${app} and switches_with is not null order by switches_with, chosen desc, next_load_at, row_id) c
    where d.app = ${app} and d.switches_with = c.switches_with`
}

const NOTHING_LOADED = { run_key: null, last_loaded_at: null, row_count: null, last_tried_at: null, last_outcome: null, last_problem: null, problem_alerted: false }

/** The dataset's loads are gone (its copy was rebuilt): it says so. */
export async function forgetLoads(key: string): Promise<void> {
  await sql`update dataset set ${sql(NOTHING_LOADED)} where row_id = ${key}`
}

export type Attempt =
  | { outcome: 'Loaded'; rows: number; runKey: string | null }
  | { outcome: 'No New Run' }
  | { outcome: 'Refused' | 'Failed'; problem: string }

/** How a try to load ended, on the dataset's own row. Its `updated_at` stays:
 *  that is for a person's change, and moving it would refuse the save of
 *  someone choosing when the dataset loads while it loads. */
export async function recordAttempt(key: string, attempt: Attempt): Promise<void> {
  const values = attempt.outcome === 'Loaded' ? { row_count: attempt.rows, run_key: attempt.runKey, last_problem: null, problem_alerted: false }
    : attempt.outcome === 'No New Run' ? { last_problem: null, problem_alerted: false }
      : { last_problem: attempt.problem }
  await sql`update dataset set ${sql({ last_outcome: attempt.outcome, ...values })}, last_tried_at = clock_timestamp(),
    last_loaded_at = ${attempt.outcome === 'Loaded' ? sql`clock_timestamp()` : sql`last_loaded_at`} where row_id = ${key}`
}
