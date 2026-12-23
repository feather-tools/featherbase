import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { PAGE_FRAME, PAGE_READY, type PageStatus } from 'shared'
import { Button, Notice, Skeleton, raisedClasses, useToast } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { useRealtime } from '../lib/realtime'
import { CannotShow } from '../components/CannotShow'
import type { FromFrame, FromShell } from '../page-frame/protocol'

// A page (ADR 0034): a React component saved at run time. It is drawn in a document of its own (page-frame/), which
// reads and saves as the person looking, and draws its own heading. The shell adds only what a builder needs.

export interface OpenedPage {
  name: string
  title: string
  module: string
  status: PageStatus
  description: string | null
  /** What the frame runs; null when the source does not compile any more. */
  code: string | null
  /** For someone who may build. */
  source?: string
  problem?: string | null
  updated_at: string
  /** The page is one this person may build. */
  builds: boolean
  /** What is shown is the draft, not what everyone else sees. */
  draft: boolean
  /** A draft is waiting beside the live page. */
  has_draft: boolean
}

export function PageView({ name, search, onSearch }: {
  name: string
  /** The address's query string: where the page's lists keep their filters and its script its choices. */
  search: string
  onSearch: (search: string) => void
}) {
  const client = useQueryClient()
  const [live, setLive] = useState(false)
  const page = useQuery({
    queryKey: ['page', name, live],
    queryFn: () => api.get<OpenedPage>(`/api/pages/${encodeURIComponent(name)}${live ? '?live=1' : ''}`),
    placeholderData: (before) => before,
  })
  // A saved change shows at once in every window a builder has open: nothing is deployed, and nobody presses reload.
  useRealtime([`row:Page:${name}`], () => void client.invalidateQueries({ queryKey: ['page', name] }))
  const [problem, setProblem] = useState<{ of: string; said: string } | null>(null)
  const [editing, setEditing] = useState(false)
  const toast = useToast()
  if (page.isError && !page.data) return <CannotShow error={page.error} what="page" named={name} onRetry={() => void page.refetch()} />
  if (!page.data) return <Skeleton label="Loading page" lines={4} />
  const shown = page.data
  const version = `${shown.updated_at} ${shown.draft}`

  const change = async (values: Record<string, unknown>, said: string) => {
    try {
      await api.patch(`/api/table/Page/${encodeURIComponent(name)}`, { ...values, updated_at: shown.updated_at })
      setLive(false)
      toast({ tone: 'positive', message: said })
    } catch (error) {
      toast({ tone: 'negative', message: (error as Error).message })
    }
    await client.invalidateQueries({ queryKey: ['page', name] })
    void client.invalidateQueries({ queryKey: ['home-pages'] })
    // #1757: an app's sidebar marks a draft.
    void client.invalidateQueries({ queryKey: ['made-app'] })
  }
  return (
    <div className="flex flex-col" style={{ minHeight: 'calc(100vh - 5rem)' }}>
      {shown.builds && !shown.has_draft && (
        <div className="mb-3 flex justify-end" data-testid="page-builder-bar"><Button onClick={() => setEditing(true)}>Edit Code</Button></div>
      )}
      {editing && shown.source !== undefined && (
        <EditCode name={name} source={shown.source} updatedAt={shown.updated_at} onClose={() => setEditing(false)}
          onSaved={() => { setEditing(false); setLive(false); void client.invalidateQueries({ queryKey: ['page', name] }) }} />
      )}
      {shown.builds && shown.has_draft && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-control bg-subtle px-3 py-2 text-sm text-ink" data-testid="page-draft-bar">
          <span className="mr-auto">
            {shown.status === 'Draft' ? 'Only people who build pages can see this one until you publish it.'
              : shown.draft ? 'You are looking at your draft. Everyone else still sees the published page.' : 'This is the published page. A draft is waiting.'}
          </span>
          {shown.draft && <Button onClick={() => setEditing(true)}>Edit Code</Button>}
          {shown.status === 'Published' && <Button onClick={() => setLive((was) => !was)}>{shown.draft ? 'See Published Page' : 'See Draft'}</Button>}
          {shown.draft && <Button onClick={() => void change({ source: shown.source, draft_source: null }, 'Published')}>Publish</Button>}
        </div>
      )}
      {shown.builds && problem?.of === version && (
        <div className="mb-3"><Notice tone="negative"><p className="font-medium">This page has a mistake.</p><p data-testid="page-problem">{problem.said}</p></Notice></div>
      )}
      {shown.code === null
        ? <Notice tone="negative"><p className="font-medium">This page cannot be shown.</p>{shown.builds && <p className="whitespace-pre-wrap" data-testid="page-problem">{shown.problem}</p>}</Notice>
        : <PageFrame key={version} code={shown.code} title={shown.title} search={search} onSearch={onSearch}
        onProblem={(said) => {
          setProblem((held) => (held?.of === version ? held : { of: version, said }))
          // Kept for the agent that wrote the page, so it can put it right without being told.
          if (shown.builds) void api.post(`/api/pages/${encodeURIComponent(name)}/problem`, { problem: said, updated_at: shown.updated_at }).catch(() => {})
          }} />}
    </div>
  )
}

/** #1757: the page's file, changed in the browser. A save is the draft's: checked by the server, and drawn at once. */
function EditCode({ name, source, updatedAt, onClose, onSaved }: { name: string; source: string; updatedAt: string; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(source)
  const [busy, setBusy] = useState(false)
  const [mistakes, setMistakes] = useState<string | null>(null)
  const save = async () => {
    setBusy(true)
    setMistakes(null)
    try {
      await api.patch(`/api/table/Page/${encodeURIComponent(name)}`, { draft_source: text, updated_at: updatedAt })
      onSaved()
    } catch (error) {
      const { message, fields } = error as { message: string; fields?: Record<string, string> }
      setMistakes(fields?.draft_source ?? message)
      setBusy(false)
    }
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 p-6" onClick={() => !busy && text === source && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Edit Code" className={raisedClasses('flex h-full w-full max-w-5xl flex-col gap-3 p-5')} onClick={(event) => event.stopPropagation()}>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold text-ink">Edit Code</h2>
          <p className="text-xs text-ink-muted">One React component. Imports: react, @featherbase/ui-kit, @featherbase/sdk.</p>
        </div>
        <textarea aria-label="The page's code" spellCheck={false} value={text} onChange={(event) => setText(event.target.value)}
          className="min-h-0 flex-1 resize-none rounded-control bg-subtle p-3 font-mono text-[13px] leading-5 text-ink focus-visible:outline-2 focus-visible:outline-focus" />
        {mistakes && <p role="alert" className="max-h-32 overflow-auto whitespace-pre-wrap rounded-control bg-negative-tint px-3 py-2 text-sm text-ink" data-testid="page-code-mistakes">{mistakes}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button variant="primary" disabled={busy || text === source} onClick={() => void save()}>{busy ? 'Saving…' : 'Save Draft'}</Button>
        </div>
      </div>
    </div>
  )
}

const themeNow = () => (document.documentElement.dataset.theme === 'dark' ? 'dark' as const : 'light' as const)

function PageFrame({ code, title, search, onSearch, onProblem }: {
  code: string
  title: string
  search: string
  onSearch: (search: string) => void
  onProblem: (said: string) => void
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const navigate = useNavigate()
  const now = { search, onSearch, onProblem, navigate }
  const latest = useRef(now)
  const taken = useRef(false)
  const [blank, setBlank] = useState(false)
  latest.current = now

  useEffect(() => {
    let port: MessagePort | null = null
    const say = (message: FromShell) => port?.postMessage(message)
    const open = (href: string, newTab: boolean) => {
      const to = new URL(href, location.origin)
      if (newTab || to.origin !== location.origin) window.open(to.href, '_blank', 'noopener')
      else if (to.pathname.startsWith('/featherbase/')) void latest.current.navigate({ href: to.pathname + to.search + to.hash })
      else location.assign(to.href)
    }
    const hear = ({ data }: MessageEvent<FromFrame>) => {
      switch (data.say) {
        case 'search': return latest.current.onSearch(data.search)
        case 'open': return open(data.href, data.newTab)
        case 'problem': return latest.current.onProblem(data.message)
      }
    }
    const ready = (event: MessageEvent) => {
      const to = frame.current?.contentWindow
      if (!to || event.source !== to || event.data !== PAGE_READY || port) return
      const channel = new MessageChannel()
      port = channel.port1
      taken.current = true
      setBlank(false)
      port.onmessage = hear
      to.postMessage(PAGE_READY, location.origin, [channel.port2])
      say({ say: 'page', page: { code, title, search: latest.current.search, theme: themeNow() } })
    }
    const painted = new MutationObserver(() => say({ say: 'theme', theme: themeNow() }))
    painted.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    window.addEventListener('message', ready)
    return () => {
      window.removeEventListener('message', ready)
      painted.disconnect()
      port?.close()
    }
    // One frame draws one version of a page: a new version is a new frame (its key).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <>
      {blank && <Notice tone="negative">This page could not be drawn. Reload the window; if it stays like this, the platform’s modules may need building again.</Notice>}
      <iframe ref={frame} src={PAGE_FRAME} title={title} data-testid="page-frame" className="-mx-1 w-[calc(100%+0.5rem)] flex-1 border-0"
        // The frame's code has run by now, and says it is ready at once. Silence means it never came.
        onLoad={() => window.setTimeout(() => setBlank(!taken.current), 2000)} />
    </>
  )
}
