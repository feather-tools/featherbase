// #2034: what a prototype adds to the screen it tries out. A prototype is a page in a real local Featherbase, made of
// the kit's own parts with made-up rows (docs/GETTING-STARTED.md, "Prototype a screen"). These are the only parts that
// exist for prototypes alone: the strip that says so and switches the state shown, and the box around a part the kit
// does not have yet. A built screen uses neither.
import { createContext, useContext, useState, type ReactNode } from 'react'
import { Button } from './Button'
import { ProblemPage } from './ProblemPage'
import { Segmented } from './Segmented'
import { Skeleton } from './Skeleton'

/** The states a screen is agreed in, not only the full one. */
export const PROTOTYPE_STATES = ['populated', 'empty', 'loading', 'failed', 'no-access'] as const
export type PrototypeState = (typeof PROTOTYPE_STATES)[number]
const LABEL: Record<PrototypeState, string> = { populated: 'Populated', empty: 'Empty', loading: 'Loading', failed: 'Failed', 'no-access': 'No Access' }

const StateContext = createContext<PrototypeState>('populated')

/** The state the person looking at the prototype chose. */
export const usePrototypeState = (): PrototypeState => useContext(StateContext)

/** The prototype's made-up rows as the chosen state has them: all of them, or none when it is shown empty. */
export function usePrototypeRows<T>(rows: T[]): T[] {
  return usePrototypeState() === 'empty' ? [] : rows
}

const stateInAddress = (): PrototypeState => {
  const asked = new URLSearchParams(window.location.search).get('state')
  return PROTOTYPE_STATES.find((state) => state === asked) ?? 'populated'
}

/**
 * Around a prototype's screen: one strip saying it is a prototype on made-up data, with the switch between its states.
 * Loading, failed and no access are drawn here, as every screen draws them; populated and empty are the screen's own,
 * through usePrototypeRows. The state is kept in the address (`?state=empty`), so a link or a screenshot names it.
 */
export function PrototypeFrame({ name, children }: { name: string; children: ReactNode }) {
  const [state, setState] = useState(stateInAddress)
  const choose = (to: PrototypeState) => {
    setState(to)
    const address = new URL(window.location.href)
    if (to === 'populated') address.searchParams.delete('state')
    else address.searchParams.set('state', to)
    window.history.replaceState(window.history.state, '', address)
  }
  return (
    <StateContext.Provider value={state}>
      <div className="flex h-full min-h-0 flex-col" data-prototype={name} data-prototype-state={state}>
        <div className="flex shrink-0 flex-wrap items-center gap-3 bg-caution-tint px-4 py-1.5 text-sm text-ink">
          <span className="min-w-0 flex-1"><strong className="font-semibold">Prototype</strong> · {name} · made-up data, nothing is saved</span>
          <Segmented label="State shown" value={state} onChange={choose} options={PROTOTYPE_STATES.map((value) => ({ value, label: LABEL[value] }))} />
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          {state === 'loading' ? <Skeleton label="Loading" lines={6} className="p-6" />
            : state === 'failed' ? <ProblemPage kind="failed" title="This could not be loaded" body="Something went wrong on the way. Nothing was changed." action={<Button onClick={() => choose('populated')}>Try Again</Button>} />
            : state === 'no-access' ? <ProblemPage kind="no-access" title="You can’t open this" body="Your roles don’t include it. Ask a System Manager if you need it." action={null} />
            : children}
        </div>
      </div>
    </StateContext.Provider>
  )
}

/**
 * A part the screen needs and the kit does not have yet. It is built inside this box from the nearest parts the kit
 * has, never styled by hand, so the gap is seen by whoever agrees the screen and is decided once, as a shared part.
 * `pnpm prototype` lists every one.
 */
export function NotInKit({ part, children }: { part: string; children: ReactNode }) {
  return (
    <div data-not-in-kit={part} className="rounded-card bg-caution-tint p-3">
      <p className="m-0 mb-2 text-xs font-semibold text-caution">Not in the kit yet: {part}</p>
      {children}
    </div>
  )
}
