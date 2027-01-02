import { Component, useEffect, useState, type ReactNode } from 'react'
import { useRouter, type ErrorComponentProps } from '@tanstack/react-router'
import { Button, Notice, ProblemPage, UnsavedDialog } from '@featherbase/ui-kit'
import { browserAsks, checkPageAge, mayLoseSomething, usePageIsOlder } from '../lib/page-age'
import { pageLoad } from '../lib/page-load'
import { reportCrash } from '../lib/page-crash'

// #1960: what a page says when the site was updated under it, and when it stops working: one button for both.

/** Loads this page again. Asks first where something may be lost; the browser asks about a form that guards itself. */
export function LoadAgain() {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <Button className="w-fit shrink-0" onClick={() => { if (!browserAsks() && mayLoseSomething()) setAsking(true); else pageLoad.reload() }}>Load Again</Button>
      <UnsavedDialog open={asking} testId="load-again-dialog" title="Load the page again?" stay="Stay" go="Load Again"
        body="Anything you typed or chose here that isn't saved yet will be lost."
        onStay={() => setAsking(false)} onGo={() => pageLoad.reload()} />
    </>
  )
}

/** One line at the top of the page, with the button that loads it again. */
export function LoadAgainNotice({ tone, words, testId }: { tone: 'caution' | 'negative'; words: string; testId?: string }) {
  return (
    <div data-testid={testId} className="relative z-30 shrink-0 bg-canvas px-2 pt-2">
      <Notice tone={tone} className="py-1.5 [&>svg]:self-center">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><span>{words}</span><LoadAgain /></div>
      </Notice>
    </div>
  )
}

/** On every page, under the bar, once the site was updated since the page was loaded. */
export function SiteUpdated() {
  return usePageIsOlder() ? <LoadAgainNotice testId="site-updated" tone="caution" words="The site was just updated. Load the page again to go on." /> : null
}

/** In place of an Admin page that can't draw itself. */
function StoppedWorking() {
  // An update may be why, and then the top of the page says so too.
  useEffect(() => { void checkPageAge() }, [])
  return <ProblemPage kind="failed" title="This page stopped working" body="Load it again to go on. What went wrong was noted in the site's log." action={<LoadAgain />} />
}

/** The Admin's page that failed while drawing: its frame stays wherever the frame itself still draws. */
export function AdminPageStopped({ error }: ErrorComponentProps) {
  const page = useRouter().state.matches.at(-1)?.fullPath ?? '/'
  useEffect(() => { reportCrash(error, page) }, [error, page])
  return <div className="p-4"><StoppedWorking /></div>
}

/** Draws `instead` when its children can't draw themselves, and tells the log. */
export class Undrawn extends Component<{ page: string; instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error: unknown) { reportCrash(error, this.props.page) }
  render() { return this.state.failed ? this.props.instead : this.props.children }
}
