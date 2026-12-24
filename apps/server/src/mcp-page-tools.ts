// #1410: the page tools of /mcp. Like every tool here each call is inner /api
// requests with the agent's own token (ADR 0021), so a page an agent saves is
// checked and refused exactly as a person's is: each save is the normal row
// save of the Page Table.
import * as z from 'zod'
import { PAGE_GUIDE, editPageHtml, pageHref, type PageEdit } from 'shared'
import { AppError } from './errors'
import { ALTERS, ALTERS_AGAIN, READS, tablePath, type Api, type Json, type RegisterTool } from './mcp-common'

const nameArg = z.string().min(1).describe('The page\'s name, which is its address: lower-case words joined by hyphens, e.g. "reorder-plan"')
const pagePath = (name: string) => `/api/pages/${encodeURIComponent(name)}`
const rowPath = (name: string) => `${tablePath('Page')}/${encodeURIComponent(name)}`
const given = (values: Json): Json => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined))
const stamp = z.string().describe('The page\'s updated_at as get_page or your last save gave it; refused if someone changed the page since')
const where = (saved: Json) => ({ name: saved.row_id, address: pageHref(String(saved.row_id)), title: saved.title, module: saved.module, status: saved.status, updated_at: saved.updated_at })

export function registerPageTools(tool: RegisterTool, api: Api) {
  tool('page_guide',
    'How to write a page: a custom screen saved as one HTML file and open in Featherbase at once, with nothing deployed. '
    + 'The tags that place the platform\'s own list and form, how to take pieces off them and add to them, what a script may use, the look, and a page to start from. '
    + 'Read this before save_page.',
    {}, READS, async () => ({ guide: PAGE_GUIDE }))

  tool('list_pages', 'The pages you can open, with each one\'s module and whether it is a Draft or Published.',
    {}, READS, () => api('GET', '/api/pages'))

  tool('get_page',
    'One page: its HTML (the draft, when it has one), its updated_at, which every change to it takes, and `problem`: what went wrong when a person last opened it. '
    + 'After a change, ask them to look, then read this for the problem.',
    { name: nameArg }, READS, ({ name }) => api('GET', pagePath(name)))

  tool('save_page',
    'Save a page\'s whole HTML as its draft: a new page, or one that exists (then pass updated_at). It is open at its address at once, and anyone who has it open sees the change. '
    + 'Only people who may build see a draft; publish_page shows it to everyone. '
    + 'A tag that names a Table, column or setting that is not there is refused, with one line per mistake, and nothing is saved. For a small change use edit_page.',
    {
      name: nameArg,
      html: z.string().min(1).describe('The page, as page_guide describes it'),
      title: z.string().min(1).optional().describe('The page\'s heading, which Featherbase draws; needed for a new page'),
      module: z.string().min(1).optional().describe('The group the page is listed under, beside the Tables of the same module'),
      description: z.string().optional(),
      updated_at: stamp.optional(),
    },
    ALTERS,
    async ({ name, html, updated_at, ...values }) => {
      const { pages } = (await api('GET', '/api/pages')) as { pages: { name: string }[] }
      const exists = pages.some((page) => page.name === name)
      if (exists && !updated_at) throw new AppError('ValidationError', 'This page exists. Read it first (get_page) and pass the updated_at it gave')
      const row = { ...given(values), draft_html: html }
      return where(exists ? await api('PATCH', rowPath(name), { ...row, updated_at }) : await api('POST', tablePath('Page'), { row_id: name, ...row }))
    })

  tool('edit_page',
    'Change part of a page: each old_text is replaced by its new_text, in order, in the page\'s draft. Every old_text must be in the page exactly once. '
    + 'If one is not, or the page would be wrong, nothing is saved. Anyone who has the page open sees the change at once.',
    {
      name: nameArg,
      edits: z.array(z.object({ old_text: z.string().min(1), new_text: z.string() })).min(1),
      updated_at: stamp,
    },
    ALTERS_AGAIN,
    async ({ name, edits, updated_at }) => {
      const page = await api('GET', pagePath(name))
      let html: string
      try { html = editPageHtml(String(page.html), edits as PageEdit[]) } catch (error) { throw new AppError('ValidationError', (error as Error).message) }
      return where(await api('PATCH', rowPath(name), { draft_html: html, updated_at }))
    })

  tool('publish_page',
    'Show a page\'s draft to everyone signed in, in place of what they saw before. Do it only when the person asks: until then only people who may build see the draft.',
    { name: nameArg, updated_at: stamp }, ALTERS,
    async ({ name, updated_at }) => {
      const page = await api('GET', pagePath(name))
      if (!page.draft) throw new AppError('ValidationError', 'This page has no draft: everyone already sees it as it is')
      return where(await api('PATCH', rowPath(name), { html: page.html, draft_html: null, updated_at }))
    })
}
