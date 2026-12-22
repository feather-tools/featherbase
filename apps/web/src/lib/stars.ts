import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useToast } from '@featherbase/ui-kit/internal'
import { api, ApiError } from './api'

// #1650: the person's stars. One read of their whole list serves every star on
// the page, the list's Starred filter, the Starred page and the sidebar, so a
// star changed in one place shows in all of them at once.

export interface Star {
  /** The stored Table: a record starred through a view is its base Table's. */
  table: string
  row_id: string
  title: string
  status: string | null
  finished: boolean
}
type Ref = Pick<Star, 'table' | 'row_id'>

const KEY = ['stars']
export const starKey = (s: Ref) => JSON.stringify([s.table, s.row_id])
const same = (a: Ref) => (b: Ref) => a.table === b.table && a.row_id === b.row_id

export function useStars(enabled = true) {
  return useQuery({
    queryKey: KEY,
    enabled,
    queryFn: () => api.get<{ stars: Star[] }>('/api/stars').then((r) => r.stars),
    // Every row's star reads this: a page of rows asks once. Changes ask again (below, and SidebarStarred).
    staleTime: 30_000,
  })
}

export function useTableStars(table: string, enabled = true): { ready: boolean; ids: string[]; has: (rowId: string) => boolean } {
  const { data } = useStars(enabled)
  const ids = (data ?? []).filter((s) => s.table === table).map((s) => s.row_id)
  return { ready: data !== undefined, ids, has: (rowId) => ids.includes(rowId) }
}

/** `list` with `ref` put just above `above`, or at the bottom. */
export function moved(list: Star[], ref: Ref, above: Ref | null): Star[] {
  const star = list.find(same(ref))
  if (!star || (above && same(ref)(above))) return list
  const rest = list.filter((s) => s !== star)
  const at = above ? rest.findIndex(same(above)) : rest.length
  return at < 0 ? list : [...rest.slice(0, at), star, ...rest.slice(at)]
}

// While a change is on its way, an answer to an earlier one may not know it yet: the list is asked for again once the
// last of them has landed.
let onTheWay = 0
// One save at a time, in the order they were made: two quick moves, or a star put on and off, never cross.
let lastSave: Promise<unknown> = Promise.resolve()

/** The changes a person makes to their stars. Each shows at once, and is taken back with a message if it fails. */
export function useStarChange() {
  const queryClient = useQueryClient()
  const toast = useToast()

  async function change(next: (list: Star[]) => Star[], save: () => Promise<unknown>) {
    onTheWay++
    try {
      await queryClient.cancelQueries({ queryKey: KEY })
      const before = queryClient.getQueryData<Star[]>(KEY)
      queryClient.setQueryData<Star[]>(KEY, (list) => list && next(list))
      try {
        const saving = lastSave.then(save)
        lastSave = saving.catch(() => {})
        await saving
      } catch (err) {
        queryClient.setQueryData(KEY, before)
        toast({ tone: 'negative', message: `Your stars were not changed: ${err instanceof ApiError ? err.message : 'the server could not be reached.'}` })
      }
    } finally {
      onTheWay--
      if (onTheWay === 0) void queryClient.invalidateQueries({ queryKey: KEY })
    }
  }

  return {
    star: (ref: Ref & { title: string }, on: boolean) => void change(
      (list) => (on ? [{ ...ref, status: null, finished: false }, ...list.filter((s) => !same(ref)(s))] : list.filter((s) => !same(ref)(s))),
      () => (on
        ? api.put('/api/stars', { table: ref.table, row_id: ref.row_id })
        : api.delete(`/api/stars/${encodeURIComponent(ref.table)}/${encodeURIComponent(ref.row_id)}`)),
    ),
    move: (ref: Ref, above: Ref | null) => void change(
      (list) => moved(list, ref, above),
      () => api.post('/api/stars/move', { table: ref.table, row_id: ref.row_id, above: above && { table: above.table, row_id: above.row_id } }),
    ),
    clearFinished: () => void change((list) => list.filter((s) => !s.finished), () => api.post('/api/stars/clear_finished')),
  }
}

/** Asks for the list again: a starred record changed somewhere, so its title, status or place may have. */
export function useRefreshStars() {
  const queryClient = useQueryClient()
  return () => { if (onTheWay === 0) void queryClient.invalidateQueries({ queryKey: KEY }) }
}
