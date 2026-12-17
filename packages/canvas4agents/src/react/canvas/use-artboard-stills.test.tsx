import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ArtboardCommand, ArtboardResult } from '../../protocol.js'
import {
  type ArtboardStillsOptions,
  clearStillCache,
  STILL_DEBOUNCE_MS,
  type StillSource,
  useArtboardStills,
} from './use-artboard-stills.js'

// Stills decide what a sleeping artboard shows. A stale one shows content that is gone; a leaked
// object URL keeps its image in memory for the life of the tab; two renders at once bring back the
// memory peak the queue exists to avoid. None of these fail loudly.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Deferred = {
  command: ArtboardCommand
  artboardId: string
  resolve: (r: ArtboardResult) => void
}

let created: string[]
let revoked: string[]
let calls: Deferred[]
let sources: Record<string, StillSource>
let root: Root
let container: HTMLDivElement
let latest: ReturnType<typeof useArtboardStills>

function thumbnail(): ArtboardResult {
  return {
    ok: true,
    thumbnail: {
      blob: new Blob(['x'], { type: 'image/webp' }),
      width: 400,
      height: 300,
      pageWidth: 1280,
      pageHeight: 960,
    },
  }
}

function Probe(props: Omit<ArtboardStillsOptions, 'send' | 'sourceOf' | 'paused'>) {
  latest = useArtboardStills({
    ...props,
    paused: false,
    sourceOf: (id) => sources[id],
    send: (artboardId, command) =>
      new Promise((resolve) => calls.push({ artboardId, command, resolve })),
  })
  return null
}

const live = { current: new Set(['a', 'b']) as ReadonlySet<string> }

function render(trigger: unknown, canvasId: string | undefined = 'canvas-1') {
  act(() => {
    root.render(
      <Probe artboardIds={['a', 'b']} canvasId={canvasId} live={live} trigger={trigger} />,
    )
  })
}

async function flush(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function answer(index: number, result: ArtboardResult) {
  await act(async () => {
    calls[index]?.resolve(result)
    await vi.advanceTimersByTimeAsync(0)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  created = []
  revoked = []
  calls = []
  let count = 0
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const url = `blob:still-${++count}`
    created.push(url)
    return url
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((url) => {
    revoked.push(url)
  })
  sources = {
    a: { html: '<p>a</p>', viewport: 'desktop', height: 900 },
    b: { html: '<p>b</p>', viewport: 'desktop', height: 900 },
  }
  clearStillCache()
  container = document.createElement('div')
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('artboard stills', () => {
  test('waits for the page to settle, then renders one artboard at a time', async () => {
    render(1)
    await flush(STILL_DEBOUNCE_MS - 1)
    expect(calls).toHaveLength(0)
    await flush(1)
    expect(calls.map((call) => call.artboardId)).toEqual(['a'])
    await answer(0, thumbnail())
    expect(calls.map((call) => call.artboardId)).toEqual(['a', 'b'])
    await answer(1, thumbnail())
    expect(Object.keys(latest.stills)).toEqual(['a', 'b'])
  })

  test('a new still revokes the URL of the one it replaces, and unmount revokes the rest', async () => {
    render(1)
    await flush(STILL_DEBOUNCE_MS)
    await answer(0, thumbnail())
    await answer(1, thumbnail())
    const first = latest.stills.a?.url
    sources.a = { html: '<p>a, edited</p>', viewport: 'desktop', height: 900 }
    render(2)
    await flush(STILL_DEBOUNCE_MS)
    await answer(2, thumbnail())
    expect(latest.stills.a?.url).not.toBe(first)
    expect(revoked).toEqual([first])
    act(() => root.unmount())
    expect(new Set(revoked)).toEqual(new Set(created))
    root = createRoot(container)
  })

  test('a still whose content changed while it rendered is discarded', async () => {
    render(1)
    await flush(STILL_DEBOUNCE_MS)
    sources.a = { html: '<p>a, edited mid-render</p>', viewport: 'desktop', height: 900 }
    await answer(0, thumbnail())
    expect(latest.stills.a).toBeUndefined()
    expect(created).toHaveLength(0)
  })

  test('content the bridge cannot render is not retried until it changes', async () => {
    render(1)
    await flush(STILL_DEBOUNCE_MS)
    await answer(0, { ok: false, error: 'tainted' })
    await answer(1, thumbnail())
    expect(latest.failed.a).toEqual(sources.a)
    render(2)
    await flush(STILL_DEBOUNCE_MS * 4)
    expect(calls.filter((call) => call.artboardId === 'a')).toHaveLength(1)
  })

  test('a remount restores stills from the tab cache, scoped by canvas id', async () => {
    render(1)
    await flush(STILL_DEBOUNCE_MS)
    await answer(0, thumbnail())
    await answer(1, thumbnail())
    act(() => root.unmount())
    root = createRoot(container)
    render(1)
    expect(Object.keys(latest.stills)).toEqual(['a', 'b'])
    act(() => root.unmount())
    root = createRoot(container)
    render(1, 'canvas-2')
    expect(latest.stills).toEqual({})
  })
})
