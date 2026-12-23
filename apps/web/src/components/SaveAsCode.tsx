// #1757: an app made inside Featherbase, as the folder of code it becomes.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button, EmptyState, Notice, PageHeader, Skeleton, cardClasses, saveFile, useToast } from '@featherbase/ui-kit'
import { ApiError, api, getToken } from '../lib/api'
import { useMadeApp } from '../lib/made-app'

export interface AppCode { folder: string; files: { path: string; text: string }[]; notes: string[] }

export function SaveAsCode() {
  const { name, app } = useMadeApp()
  const toast = useToast()
  const code = useQuery({ queryKey: ['made-app', name, 'code', app?.updated_at], queryFn: () => api.get<AppCode>(`/api/made_apps/${name}/code`), enabled: Boolean(name && app), retry: false })
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!name) return <EmptyState title="Open an app first" body="Save As Code saves the app you are in. Open one where you switch between apps." />
  if (code.error) return <Notice tone="negative"><p className="font-medium">This app cannot be saved as code yet.</p><p className="whitespace-pre-wrap">{code.error instanceof ApiError ? code.error.message : String(code.error)}</p></Notice>
  if (!code.data) return <Skeleton label="Writing the app's code" lines={5} />
  const download = async () => {
    setBusy(true)
    try {
      const answer = await fetch(`/api/made_apps/${name}/code.zip`, { headers: { Authorization: `Bearer ${getToken()}` } })
      if (!answer.ok) throw new Error((await answer.json().catch(() => null))?.error?.message ?? 'The download failed')
      saveFile(await answer.blob(), `${code.data.folder}.zip`)
    } catch (error) {
      toast({ tone: 'negative', message: (error as Error).message })
    }
    setBusy(false)
  }
  const shown = code.data.files.find((file) => file.path === open) ?? code.data.files[0]!
  return (
    <div className="flex flex-col gap-4" data-testid="save-as-code">
      <PageHeader title="Save As Code" status={`${app?.title ?? name} as a folder of code: the same pages, its Tables, and a main file with the sidebar.`}
        actions={<Button variant="primary" disabled={busy} onClick={() => void download()}>{busy ? 'Preparing…' : 'Download Zip'}</Button>} />
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-ink">
        <li>Unzip it into your apps folder, as <code className="font-mono text-[13px]">{code.data.folder}/</code>.</li>
        <li>Build and install it like any other app.</li>
        <li>The installed app takes this one’s place, and keeps the rows of its Tables.</li>
      </ol>
      {code.data.notes.map((note) => <Notice key={note} tone="caution">{note}</Notice>)}
      <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)]">
        <ul className="flex flex-col gap-0.5" aria-label="Files">
          {code.data.files.map((file) => (
            <li key={file.path}>
              <button type="button" onClick={() => setOpen(file.path)} aria-current={file.path === shown.path ? 'true' : undefined}
                className={`w-full rounded-control px-2 py-1 text-left font-mono text-[13px] ${file.path === shown.path ? 'bg-subtle font-medium text-ink' : 'text-ink-muted hover:bg-subtle'}`}>{file.path}</button>
            </li>
          ))}
        </ul>
        <pre className={cardClasses('max-h-[60vh] overflow-auto p-4 font-mono text-[13px] leading-5 text-ink')} data-testid="code-file"><code>{shown.text}</code></pre>
      </div>
    </div>
  )
}
