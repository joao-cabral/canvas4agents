// @vitest-environment node
import { afterEach, describe, expect, test, vi } from 'vitest'
import { CAPTURE_NOT_OPEN, CaptureQueue, captureThroughChat } from './captures.js'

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

  test('a View seen lately that is slow to poll still gets the capture', async () => {
    vi.useFakeTimers()
    let now = 0
    const queue = new CaptureQueue({ now: () => now, watchMs: 4000, pickupMs: 10_000 })
    queue.take('p')
    // A host held the App's calls while the model's call ran: no poll for 20 s.
    now = 20_000
    expect(queue.watching('p')).toBe(false)
    const pending = queue.request('p', { file: 'main', id: 'home' })
    now = 25_000
    await vi.advanceTimersByTimeAsync(5000)
    const [request] = queue.take('p')
    expect(request?.id).toBe('home')
    // Taken in time: the pickup window no longer applies.
    await vi.advanceTimersByTimeAsync(10_000)
    queue.answer('p', request?.requestId ?? 0, { ok: true, capture: IMAGE })
    await expect(pending).resolves.toEqual(IMAGE)
  })

  test('a View seen lately that never takes it: the capture fails with what to do', async () => {
    vi.useFakeTimers()
    let now = 0
    const queue = new CaptureQueue({ now: () => now, watchMs: 4000, pickupMs: 10_000 })
    queue.take('p')
    now = 60_000
    const pending = queue.request('p', { file: 'main', id: 'home' })
    const check = expect(pending).rejects.toThrow(CAPTURE_NOT_OPEN)
    await vi.advanceTimersByTimeAsync(10_000)
    await check
    // Gone: a late poll does not get it.
    expect(queue.take('p')).toEqual([])
  })

  test('a View not seen for long counts as closed', async () => {
    let now = 0
    const queue = new CaptureQueue({ now: () => now, recentMs: 600_000 })
    queue.take('p')
    now = 600_001
    expect(queue.seenRecently('p')).toBe(false)
    await expect(queue.request('p', { file: 'main', id: 'home' })).rejects.toThrow(CAPTURE_NOT_OPEN)
  })

  test('the error tells the agent to call canvas_open, as a limit of the App', () => {
    expect(CAPTURE_NOT_OPEN).toContain('canvas_open')
    expect(CAPTURE_NOT_OPEN).toContain('MCP App')
    expect(CAPTURE_NOT_OPEN).not.toMatch(/open the editor|live session/i)
  })
})

describe('captureThroughChat', () => {
  test("the chat's Studio takes it whenever it was shown, with or without a browser editor", async () => {
    for (const liveEditor of [false, true]) {
      const queue = new CaptureQueue()
      queue.take('p')
      const pending = captureThroughChat(queue, 'p', { file: 'main', id: 'home' }, liveEditor)
      const [request] = queue.take('p')
      queue.answer('p', request?.requestId ?? 0, { ok: true, capture: IMAGE })
      await expect(pending).resolves.toEqual(IMAGE)
    }
  })

  test('a browser editor captures when no Studio in the chat was seen', async () => {
    const queue = new CaptureQueue()
    await expect(captureThroughChat(queue, 'p', { file: 'main', id: 'home' }, true)).resolves.toBe(
      undefined,
    )
  })

  test('with neither, the answer says to call canvas_open', async () => {
    const queue = new CaptureQueue()
    await expect(
      captureThroughChat(queue, 'p', { file: 'main', id: 'home' }, false),
    ).rejects.toThrow(CAPTURE_NOT_OPEN)
  })
})
