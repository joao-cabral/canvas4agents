import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { ArtboardCommand, ArtboardResult } from '../../protocol.js'
import type { ArtboardStill as FrameStill } from '../frame/artboard-frame.js'
import type { CanvasViewport } from '../types.js'

/**
 * Still size: about a third of a desktop artboard and nearly a mobile one. A tall page shrinks to
 * half of this before being cut at the height ceiling; at worst ~1.2 Mpx (≈5 MB decoded), against
 * tens of MB for a live artboard.
 */
const STILL_WIDTH = 400
const STILL_MAX_HEIGHT = 3000
/** Wait after the last change (edit, load, height): images and fonts still move the layout. */
export const STILL_DEBOUNCE_MS = 1500
/** Retry after a passing refusal (text being edited, document reloading). */
const STILL_RETRY_MS = 3000
/** Refusals that pass by themselves; the others only retry with new content. */
const TRANSIENT = new Set(['busy', 'timeout', 'not_ready', 'reloaded', 'detached', 'empty'])

/** What a still depicts: when any of it changes, the still is stale. */
export type StillSource = { html: string; viewport: CanvasViewport; height: number }

export type ArtboardStillEntry = FrameStill & { source: StillSource }

export function sameStillSource(a: StillSource | undefined, b: StillSource | undefined) {
  return Boolean(a && b && a.viewport === b.viewport && a.height === b.height && a.html === b.html)
}

/**
 * Stills rendered in this tab: closing and reopening a canvas shows them at once, without
 * replaying the one-at-a-time queue. Keeps the Blob (tens of KB), not the object URL, which belongs
 * to each mount. Few entries: each also holds the HTML it depicts. Key `canvasId:artboardId`: an
 * artboard id is only unique inside its canvas. A canvas without an id does not use the cache.
 */
const STILL_CACHE_SIZE = 16
const stillCache = new Map<string, { blob: Blob; pageHeight: number; source: StillSource }>()

function cacheKey(canvasId: string | undefined, artboardId: string) {
  return canvasId ? `${canvasId}:${artboardId}` : undefined
}

function remember(key: string, entry: { blob: Blob; pageHeight: number; source: StillSource }) {
  stillCache.delete(key)
  stillCache.set(key, entry)
  for (const oldest of stillCache.keys()) {
    if (stillCache.size <= STILL_CACHE_SIZE) break
    stillCache.delete(oldest)
  }
}

/** Empties the tab cache (tests, or an app that signs out). */
export function clearStillCache() {
  stillCache.clear()
}

export type ArtboardStillsOptions = {
  /** Canvas id: scope of the tab cache (without it, no cache). */
  canvasId: string | undefined
  artboardIds: readonly string[]
  /** Live artboards of the last decision (read when rendering; only they have a bridge). */
  live: RefObject<ReadonlySet<string>>
  /** Current content; `undefined` = no measured height yet (not worth rendering). */
  sourceOf: (artboardId: string) => StillSource | undefined
  send: (artboardId: string, command: ArtboardCommand) => Promise<ArtboardResult | undefined>
  /** Changes when content may have changed (load, edit, height, screen, live set). */
  trigger: unknown
  /** A gesture in progress: no still mid-gesture. */
  paused: boolean
}

/**
 * Stills of the live artboards, asked from the bridge when the artboard settles (after `ready`
 * and every change, with a wait). They are object URLs of Blobs (no data URLs in state); the
 * previous one is revoked when replaced, and all of them on unmount or when the artboard leaves.
 * `failed` = content the bridge could not render: no retry until it changes.
 */
export function useArtboardStills({
  canvasId,
  artboardIds,
  live,
  sourceOf,
  send,
  trigger,
  paused,
}: ArtboardStillsOptions) {
  const [stills, setStills] = useState<Record<string, ArtboardStillEntry>>({})
  const stillsRef = useRef(stills)
  stillsRef.current = stills
  const [failed, setFailed] = useState<Record<string, StillSource>>({})
  const failedRef = useRef(failed)
  failedRef.current = failed
  const latest = useRef({ canvasId, live, sourceOf, send })
  latest.current = { canvasId, live, sourceOf, send }
  const idsRef = useRef(artboardIds)
  idsRef.current = artboardIds
  const running = useRef(false)
  // A trigger that arrived while the queue ran: it runs again at the end, or the change is lost.
  const pending = useRef(false)
  const mounted = useRef(false)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [retry, setRetry] = useState(0)

  const generate = useCallback(async () => {
    if (running.current) {
      pending.current = true
      return
    }
    running.current = true
    pending.current = false
    let transient = false
    try {
      // One at a time: each copies the whole document inside its iframe.
      for (const artboardId of [...latest.current.live.current]) {
        const source = latest.current.sourceOf(artboardId)
        if (!source || !latest.current.live.current.has(artboardId)) continue
        if (sameStillSource(stillsRef.current[artboardId]?.source, source)) continue
        if (sameStillSource(failedRef.current[artboardId], source)) continue
        const requestedCanvasId = latest.current.canvasId
        const result = await latest.current.send(artboardId, {
          type: 'thumbnail',
          width: STILL_WIDTH,
          maxHeight: STILL_MAX_HEIGHT,
        })
        if (!mounted.current) return
        // Removed while the bridge rendered: its cleanup already ran; a URL made now would leak.
        if (!idsRef.current.includes(artboardId)) continue
        // Another canvas, or content changed while rendering: discard and let the next round
        // render the current content.
        if (latest.current.canvasId !== requestedCanvasId) {
          pending.current = true
          continue
        }
        if (!sameStillSource(latest.current.sourceOf(artboardId), source)) {
          pending.current = true
          continue
        }
        const thumbnail = result?.ok ? result.thumbnail : undefined
        if (!thumbnail) {
          if (!result || TRANSIENT.has(result.error ?? '')) transient = true
          else setFailed((current) => ({ ...current, [artboardId]: source }))
          continue
        }
        const key = cacheKey(requestedCanvasId, artboardId)
        if (key) remember(key, { blob: thumbnail.blob, pageHeight: thumbnail.pageHeight, source })
        const url = URL.createObjectURL(thumbnail.blob)
        const before = stillsRef.current[artboardId]?.url
        const next = {
          ...stillsRef.current,
          [artboardId]: { url, pageHeight: thumbnail.pageHeight, source },
        }
        stillsRef.current = next
        setStills(next)
        if (before) URL.revokeObjectURL(before)
      }
    } finally {
      running.current = false
    }
    if ((transient || pending.current) && mounted.current) {
      clearTimeout(retryTimer.current)
      retryTimer.current = setTimeout(() => setRetry((count) => count + 1), STILL_RETRY_MS)
    }
  }, [])

  useEffect(() => {
    void trigger
    void retry
    if (paused) return
    const timer = setTimeout(() => void generate(), STILL_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [trigger, retry, paused, generate])

  // An artboard that left the canvas: its still goes with it.
  const ids = artboardIds.join('\n')
  useEffect(() => {
    const keep = new Set(ids.split('\n'))
    const gone = Object.keys(stillsRef.current).filter((artboardId) => !keep.has(artboardId))
    if (!gone.length) return
    const next = { ...stillsRef.current }
    for (const artboardId of gone) {
      const entry = next[artboardId]
      if (entry) URL.revokeObjectURL(entry.url)
      delete next[artboardId]
      const key = cacheKey(latest.current.canvasId, artboardId)
      if (key) stillCache.delete(key)
    }
    stillsRef.current = next
    setStills(next)
  }, [ids])

  // Mount: this tab's stills come back from the cache (each mount with its own URLs, revoked on
  // unmount; under StrictMode the second mount remakes the first one's).
  useEffect(() => {
    mounted.current = true
    const initial: Record<string, ArtboardStillEntry> = {}
    for (const artboardId of idsRef.current) {
      const key = cacheKey(latest.current.canvasId, artboardId)
      const cached = key ? stillCache.get(key) : undefined
      if (!cached) continue
      initial[artboardId] = {
        url: URL.createObjectURL(cached.blob),
        pageHeight: cached.pageHeight,
        source: cached.source,
      }
    }
    stillsRef.current = initial
    setStills(initial)
    return () => {
      mounted.current = false
      clearTimeout(retryTimer.current)
      for (const entry of Object.values(stillsRef.current)) URL.revokeObjectURL(entry.url)
      stillsRef.current = {}
    }
  }, [])

  return { stills, failed }
}
