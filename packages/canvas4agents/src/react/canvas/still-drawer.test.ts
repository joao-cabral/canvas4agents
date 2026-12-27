import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { drawSvg, holdDrawer } from './still-drawer.js'

// The drawing iframe is invisible: left behind, it keeps a process of the browser for the life of
// the tab; able to reach the network or the app, the page copies drawn in it could too.
const frames = () => [...document.querySelectorAll<HTMLIFrameElement>('iframe')]

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

test('one isolated iframe while there is a queue, gone after it', async () => {
  const first = holdDrawer()
  const second = holdDrawer()
  expect(frames()).toHaveLength(1)
  expect(frames()[0]?.getAttribute('sandbox')).toBe('allow-scripts')
  expect(frames()[0]?.srcdoc).toContain("default-src 'none'")
  first()
  first()
  await vi.advanceTimersByTimeAsync(5000)
  expect(frames()).toHaveLength(1)
  second()
  await vi.advanceTimersByTimeAsync(5000)
  expect(frames()).toHaveLength(0)
})

test('a drawing that never answers fails instead of holding the queue', async () => {
  const drawing = drawSvg({ svg: '<svg/>', width: 1, height: 1, background: '#fff' })
  const failed = expect(drawing).rejects.toThrow('timeout')
  await vi.advanceTimersByTimeAsync(11_000)
  await failed
  await vi.advanceTimersByTimeAsync(5000)
  expect(frames()).toHaveLength(0)
})
