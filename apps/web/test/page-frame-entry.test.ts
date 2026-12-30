// The entry of the frame a page made in Featherbase is drawn in (src/page-frame/main.ts). What the page is told and says is
// in page-frame-document.test.tsx; a frame is a document of its own, so it hears its own keys (#1894).
import { fireEvent } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import '../src/page-frame/main'

test('the keys that finish a text work in a page made in Featherbase', () => {
  const pressed = vi.fn()
  document.body.innerHTML = '<form><textarea></textarea><button>Order</button></form>'
  document.querySelector('form')!.addEventListener('submit', (e) => { e.preventDefault(); pressed() })
  fireEvent.keyDown(document.querySelector('textarea')!, { key: 'Enter', ctrlKey: true })
  expect(pressed).toHaveBeenCalledOnce()
})
