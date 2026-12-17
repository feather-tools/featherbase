// The report's shared rules, over made-up places: a store's heading, the month's period and the
// day format. Made-up stores 9901 and 9902; no real figure.
import { describe, expect, it } from 'vitest'
import { headingOf, periodOf } from './report.ts'
import type { Place } from './provider.ts'
import { isMonthChoice, monthChooser, pageView, reportLoader, visibleState } from './page.ts'

const place = (label: string, store: string, subcategory?: string[]): Place =>
  ({ label, filters: subcategory ? { store: [store], subcategory } : { store: [store] } })

describe('places that name less', () => {
  it('a place with no store adds no heading', () => {
    expect(headingOf([{ label: 'Everything', filters: {} }], '9901', 'Lakeside').sections).toEqual([])
  })
})

describe('the period', () => {
  it('is the month to date', () => {
    expect(periodOf('2026-10-15')).toEqual({ period_start: '2026-10-01', period_end: '2026-10-15' })
  })

  // #750
  it.each([
    ['2026-11-01', '2026-10-01', '2026-10-31'],
    ['2027-01-15', '2026-12-01', '2026-12-31'],
    ['2028-03-31', '2028-02-01', '2028-02-29'],
    ['2026-10-31', '2026-09-01', '2026-09-30'],
  ])('on %s, last month is %s to %s', (today, start, end) => {
    expect(periodOf(today, 'last')).toEqual({ period_start: start, period_end: end })
  })
})

describe("a store's heading", () => {
  const based = (label: string, store: string, subcategory: string[] | undefined, basis: string): Place => ({ ...place(label, store, subcategory), basis })

  it("gives each basis on the store's places with the sections those places name", () => {
    const places = [
      based('9901 / Section: Sarees', '9901', ['010101001'], 'team_leader'),
      based('9901 / Section: Tops', '9901', ['010303002'], 'section_staff, team_leader'),
      based('9901 / Section: Kids', '9901', ['010202001'], 'section_staff'),
    ]
    expect(headingOf(places, '9901', 'LKS')).toEqual({ name: 'LKS', sections: ['Kids', 'Sarees', 'Tops'], reasons: [
      { basis: 'section_staff', sections: ['Kids', 'Tops'] },
      { basis: 'team_leader', sections: ['Sarees', 'Tops'] },
    ] })
  })

  it("never carries another store's reasons or sections", () => {
    const places = [based('9901 / Section: Sarees', '9901', ['010101001'], 'team_leader'), based('9902', '9902', undefined, 'store_manager'),
      based('9902 / Section: Belts', '9902', ['010404001'], 'store_manager')]
    expect(headingOf(places, '9901', null)).toEqual({ name: null, sections: ['Sarees'], reasons: [{ basis: 'team_leader', sections: ['Sarees'] }] })
  })

  it("gives a whole-store place's basis with no section of its own", () => {
    const places = [based('9901', '9901', undefined, 'store_manager'), based('9901 / Section: Sarees', '9901', ['010101001'], 'store_manager')]
    expect(headingOf(places, '9901', 'LKS').reasons).toEqual([{ basis: 'store_manager', sections: ['Sarees'] }])
  })

  it('gives a basis whose places name no section (subcategories outside the map) with no sections', () => {
    expect(headingOf([based('9901', '9901', ['010909001'], 'assignment')], '9901', 'LKS'))
      .toEqual({ name: 'LKS', sections: [], reasons: [{ basis: 'assignment', sections: [] }] })
  })

  it('gives no reason for places that carry no basis', () => {
    expect(headingOf([place('9901 / Section: Sarees', '9901', ['010101001'])], '9901', 'LKS').reasons).toEqual([])
  })
})

// #1240: the server's own day format, so the server bundle carries no page code; the page writes days the same way.
describe('a day as people read it', () => {
  it('matches the page\'s DD-Mon-YYYY, across a month and a year boundary', async () => {
    const { dayLabel } = await import('./report.ts')
    const { shortDay } = await import('./page.ts')
    for (const day of ['2026-04-01', '2026-01-31', '2026-02-01', '2025-12-31'])
      expect(dayLabel(day)).toBe(shortDay(day))
    expect(dayLabel('2026-04-01')).toBe('01-Apr-2026')
  })
})

// #750: the page's month choice, this month or last month.
describe('choosing a month', () => {
  const loader = () => {
    const selected: [string, string | undefined][] = []
    return { selected, select: (store: string, month?: string) => { selected.push([store, month]) } }
  }

  it('drops the answers on show at once and sets the month', () => {
    const l = loader()
    const set: string[] = []
    monthChooser(l, () => '9901', m => { set.push(m) })('last')
    expect([l.selected, set]).toEqual([[['9901', 'last']], ['last']])
  })

  it('changes nothing for the month on show, as when the bar announces its first option', () => {
    const l = loader()
    const set: string[] = []
    monthChooser(l, () => '9901', m => { set.push(m) })('this')
    expect([l.selected, set]).toEqual([[], []])
  })

  it('starts from the month in the address', () => {
    const l = loader()
    const set: string[] = []
    monthChooser(l, () => '9901', m => { set.push(m) }, 'last')('last')
    expect(set).toEqual([])
  })

  it('ignores a month the page does not offer', () => {
    const l = loader()
    const set: string[] = []
    monthChooser(l, () => '9901', m => { set.push(m) })('2026-09')
    expect([l.selected, set, isMonthChoice('last'), isMonthChoice('next')]).toEqual([[], [], true, false])
  })

  it('sets the month before any store is known, selecting nothing', () => {
    const l = loader()
    const set: string[] = []
    monthChooser(l, () => undefined, m => { set.push(m) })('last')
    expect([l.selected, set]).toEqual([[], ['last']])
  })
})

describe('what is drawn for the month chosen', () => {
  const state = { store: '9901', month: 'this', embed: { ok: true }, report: { ok: true }, frameFailed: false, timedOut: false, diveReady: true }

  it("draws nothing of this month's state once last month is chosen", () => {
    expect(visibleState(state, '9901', 'last')).toEqual({ ...state, month: 'last', embed: undefined, report: undefined, diveReady: false })
  })

  it('draws the state of the store and month on show', () => {
    expect(visibleState(state, '9901', 'this')).toBe(state)
  })
})

describe('opening a month', () => {
  it('asks both reads for the month chosen', async () => {
    const asked: [string, Record<string, unknown>][] = []
    const l = reportLoader((name, payload) => { asked.push([name, payload]); return new Promise(() => {}) }, () => {})
    l.open('9901', 'last')
    expect(asked).toEqual([['report', { store: '9901', month: 'last' }], ['embed_session', { store: '9901', month: 'last' }]])
  })

  it('names no month when none is chosen, so the server opens this month', () => {
    const asked: Record<string, unknown>[] = []
    reportLoader((_name, payload) => { asked.push(payload); return new Promise(() => {}) }, () => {}).open('9901')
    expect(asked).toEqual([{ store: '9901' }, { store: '9901' }])
  })
})

describe("the page for last month", () => {
  it('opens the interactive report for last month as for this month', () => {
    expect(pageView({ embed: { ok: true, value: { frame: 'https://embed-motherduck.com/sandbox/#session=s' } }, report: { ok: true, value: { state: 'ready' } } }))
      .toEqual({ kind: 'dive', src: 'https://embed-motherduck.com/sandbox/#session=s' })
  })
})
