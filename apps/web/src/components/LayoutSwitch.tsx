import { LIST_LAYOUTS, type ListLayout } from 'shared'

// #1259: the three ways to read a list. #1623: chosen in words under Layout in the list's Views menu, drawn as the
// shared Segmented control is, with each button kept addressable as `layout-<view>`.

export const LAYOUT_LABELS: Record<ListLayout, string> = {
  table: 'Table',
  split: 'List And Record',
  panel: 'Table With Panel',
}

export function LayoutSwitch({ value, onChange }: { value: ListLayout; onChange: (layout: ListLayout) => void }) {
  return (
    <div role="group" aria-label="Layout" data-testid="layout-switch" className="inline-flex w-fit shrink-0 gap-0.5 rounded-control bg-fill p-[3px]">
      {LIST_LAYOUTS.map((layout) => (
        <button
          key={layout}
          type="button"
          aria-pressed={layout === value}
          data-testid={`layout-${layout}`}
          onClick={() => { if (layout !== value) onChange(layout) }}
          className="min-h-8 whitespace-nowrap rounded-[7px] px-3 text-[13px] text-ink-subtle transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-focus aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-pressed pointer-coarse:min-h-control motion-reduce:transition-none"
        >{LAYOUT_LABELS[layout]}</button>
      ))}
    </div>
  )
}
