// A made-up page: a market's stall board. It uses standard Tailwind classes beside the platform's tokens, as the
// apps do: two layout widths, white, bold, a small corner radius and a fixed width (the values the Jeyarama
// trial found missing), and the platform's canvas, ink and control radius.
export function StallBoard({ stalls }: { stalls: { name: string; open: boolean }[] }) {
  return (
    <main className="mx-auto max-w-3xl bg-canvas p-4 text-ink">
      <h1 className="font-bold">Stall board</h1>
      <p className="max-w-xl text-sm text-ink-muted">Which stalls are open this morning.</p>
      <ul className="mt-3 grid gap-2">
        {stalls.map((stall) => (
          <li key={stall.name} className="flex w-72 items-center justify-between rounded-control border border-border bg-surface px-3 py-2">
            <span>{stall.name}</span>
            <span className={stall.open ? 'rounded-sm bg-positive px-1.5 text-white' : 'rounded-sm bg-white px-1.5 text-ink-subtle shadow-sm'}>
              {stall.open ? 'Open' : 'Closed'}
            </span>
          </li>
        ))}
      </ul>
    </main>
  )
}
