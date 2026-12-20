// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import { CAPTURE_NOT_OPEN, CaptureQueue } from './captures.js'

// canvas_capture in a chat: the server cannot reach the Studio, so the image goes through the
// View's activity poll. A capture with no View open must fail at once with what to do, and each
// request must reach the View once and settle once.

const IMAGE = { data: 'iVBORw0KGgo=', mimeType: 'image/png', width: 10, height: 20 }

afterEach(() => {
  vi.useRealTimers()
})

describe('CaptureQueue', () => {
  test('refuses at once when no View of the project polls', async () => {
    const queue = new CaptureQueue()
    await expect(queue.request('p', { file: 'main', id: 'home' })).rejects.toThrow(CAPTURE_NOT_OPEN)
  })

  test('hands a request to the View once and resolves with its image', async () => {
    const queue = new CaptureQueue()
    queue.take('p')
    const pending = queue.request('p', { file: 'main', id: 'home', width: 800 })
    const [request] = queue.take('p')
    expect(request).toEqual({ requestId: 1, file: 'main', id: 'home', width: 800 })
    expect(queue.take('p')).toEqual([])
    expect(queue.take('other')).toEqual([])
    expect(queue.answer('p', 1, { ok: true, capture: IMAGE })).toBe(true)
    await expect(pending).resolves.toEqual(IMAGE)
    expect(queue.answer('p', 1, { ok: true, capture: IMAGE })).toBe(false)
  })

  test("rejects with the View's reason, and only from the same project", async () => {
    const queue = new CaptureQueue()
    queue.take('p')
    const pending = queue.request('p', { file: 'main', id: 'gone' })
    expect(queue.answer('q', 1, { ok: false, error: 'nope' })).toBe(false)
    queue.answer('p', 1, { ok: false, error: 'No artboard "gone".' })
    await expect(pending).rejects.toThrow('No artboard "gone".')
  })

  test('a View that stopped polling no longer counts, and a lost answer times out', async () => {
    vi.useFakeTimers()
    let now = 0
    const queue = new CaptureQueue({ now: () => now, watchMs: 4000, timeoutMs: 30_000 })
    queue.take('p')
    now = 5000
    expect(queue.watching('p')).toBe(false)
    queue.take('p')
    const pending = queue.request('p', { file: 'main', id: 'home' })
    const check = expect(pending).rejects.toThrow('did not send the image in time')
    await vi.advanceTimersByTimeAsync(30_000)
    await check
  })
})
