// #1891: App View, one row for each time a person opened a view in an app. Written here and nowhere else. Who it was
// is the session's to say, never the page's; when is this server's clock less the age the page gives.
import * as z from 'zod'
import { APP_VIEW_ID, VIEW_ENDED_BY, VIEW_READY_BY } from 'shared'
import { activeRuntimeVersions } from './app-lifecycle'
import { sql } from './db'
import { AppError } from './errors'

/** As long as the Request Log keeps what people did. */
export const APP_VIEW_RETENTION_DAYS = 400

// A tab can stay open for days; an age beyond this is a broken page's, not a person's.
const AGE_MAX = 30 * 86_400_000
const since = z.number().int().min(0).max(AGE_MAX)
const reportSchema = z.object({
  app: z.string().min(1).max(140),
  id: z.string().regex(APP_VIEW_ID),
  view: z.string().min(1).max(140),
  report: z.number().int().min(1).max(1_000_000),
  age: since,
  visible: since,
  ready: since.optional(),
  ready_by: z.enum(VIEW_READY_BY).optional(),
  hidden: since.optional(),
  returned: since.optional(),
  ended: since.optional(),
  ended_by: z.enum(VIEW_ENDED_BY).optional(),
})

/** Keep one report of an opening. False when a newer one is kept already, or the opening is somebody else's. */
export async function recordAppView(caller: { row_id: string; full_name?: string | null }, body: unknown): Promise<boolean> {
  const parsed = reportSchema.safeParse(body)
  if (!parsed.success) throw new AppError('ValidationError', 'Expected { app, id, view, report, age, visible, … }')
  const told = parsed.data
  if (!(await activeRuntimeVersions()).some((running) => running.startsWith(`${told.app}@`)))
    throw new AppError('ValidationError', `No app "${told.app}" is running here`)
  const now = Date.now()
  const at = (ms: number | undefined) => (ms === undefined ? null : new Date(now - told.age + Math.min(ms, told.age)))
  const row = {
    row_id: told.id,
    created_by: caller.row_id,
    updated_by: caller.row_id,
    opened_at: at(0),
    person: caller.row_id,
    person_name: caller.full_name?.slice(0, 140) ?? null,
    app: told.app,
    view: told.view,
    ready_at: at(told.ready),
    ready_by: told.ready === undefined ? null : told.ready_by ?? 'said_ready',
    visible_seconds: Math.round(Math.min(told.visible, told.age) / 1000),
    hidden_at: at(told.hidden),
    returned_at: at(told.returned),
    ended_at: at(told.ended),
    ended_by: told.ended === undefined ? null : told.ended_by ?? 'left',
    reports: told.report,
  }
  // Each report puts the opening a little late, by however long it took to arrive, so the earliest is the nearest. Every
  // other time is kept as so long after that one opening: how long it took to load must not depend on the network.
  const opened = sql`least(kept.opened_at, excluded.opened_at)`
  const after = (time: 'ready_at' | 'hidden_at' | 'returned_at' | 'ended_at') => sql`${opened} + (excluded.${sql(time)} - excluded.opened_at)`
  const kept = await sql`
    insert into app_view as kept ${sql(row)}
    on conflict (row_id) do update set
      opened_at = ${opened}, ready_at = ${after('ready_at')}, hidden_at = ${after('hidden_at')}, returned_at = ${after('returned_at')}, ended_at = ${after('ended_at')},
      ready_by = excluded.ready_by, visible_seconds = excluded.visible_seconds, ended_by = excluded.ended_by, reports = excluded.reports, updated_at = now()
    where kept.person = excluded.person and kept.app = excluded.app and kept.view = excluded.view and kept.reports < excluded.reports
    returning row_id`
  // Retention rides the write path, once per opening, as User Event's does.
  if (told.report === 1) await sql`delete from app_view where opened_at < now() - make_interval(days => ${APP_VIEW_RETENTION_DAYS})`
  return kept.length > 0
}
