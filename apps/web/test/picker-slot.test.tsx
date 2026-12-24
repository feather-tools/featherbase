// #1385 (slice 3): the app's pickers have one place in the page panel at a time. A sidebar that drew it, then
// gave way to another, releasing late must not take the newer sidebar's place away.
import { act, renderHook, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { attachPickersHost } from '../src/bar/pickers-host'
import { offerPickerSlot, usePickerSlot } from '../src/lib/sidebar-collapsed'

test('a late release of a replaced picker slot leaves the newer one; its own release clears it', () => {
  const first = document.createElement('div')
  const second = document.createElement('div')
  const seen = renderHook(() => usePickerSlot())
  let releaseFirst!: () => void
  let releaseSecond!: () => void
  act(() => { releaseFirst = offerPickerSlot(first) })
  expect(seen.result.current).toBe(first)
  act(() => { releaseSecond = offerPickerSlot(second) })
  expect(seen.result.current).toBe(second)
  act(() => releaseFirst())
  expect(seen.result.current).toBe(second)
  act(() => releaseSecond())
  expect(seen.result.current).toBeUndefined()
  seen.unmount()
})

test("the app's page column holds the pickers' place first while there is a picker, and not otherwise", async () => {
  document.body.innerHTML = '<div><nav></nav><main><h1>Jobs</h1></main></div>'
  const sidebar = document.querySelector('nav')!
  const seen = renderHook(() => usePickerSlot())
  let host!: ReturnType<typeof attachPickersHost>
  act(() => { host = attachPickersHost(sidebar) })
  const place = () => document.querySelector('[data-featherbase-pickers]')
  expect(place()).toBeNull()
  const picker = document.createElement('select')
  seen.result.current!.append(picker)
  await waitFor(() => expect(document.querySelector('main')!.firstElementChild).toBe(place()))
  // The app draws its page anew: the place goes back to the top of it.
  document.querySelector('main')!.prepend(document.createElement('h2'))
  await waitFor(() => expect(document.querySelector('main')!.firstElementChild).toBe(place()))
  picker.remove()
  await waitFor(() => expect(place()).toBeNull())
  act(() => host.detach())
  seen.unmount()
  document.body.replaceChildren()
})
