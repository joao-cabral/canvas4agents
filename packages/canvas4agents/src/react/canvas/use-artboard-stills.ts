import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { ArtboardCommand, ArtboardResult } from '../../protocol.js'
import type { ArtboardStill as FrameStill } from '../frame/artboard-frame.js'
import type { CanvasViewport } from '../types.js'
import { type StillStore, stillKey } from './still-store.js'

/**
 * Still size: about a third of a desktop artboard and nearly a mobile one. A tall page shrinks to
 * half of this before being cut at the height ceiling; at worst ~1.2 Mpx (≈5 MB decoded), against
 * tens of MB for a live artboard.
 */
const STILL_WIDTH = 400
const STILL_MAX_HEIGHT = 3000
/** Wait after the last change (edit, load, height): images and fonts still move the layout. */
export const STILL_DEBOUNCE_MS = 1500
/** The same for an artboard that is only live to render its still: others wait for its turn. */
export const STILL_QUEUE_MS = 40
/** How long the page may take to load its fonts and images before it is drawn as it is. */
const STILL_SETTLE_MS = 1500
/** A store slower than this does not hold the queue. */
const STORE_WAIT_MS = 800
/** Retry after a passing refusal (text being edited, document reloading). */
const STILL_RETRY_MS = 3000
/** Refusals that pass by themselves; the others only retry with new content. */
const TRANSIENT = new Set(['busy', 'timeout', 'not_ready', 'reloaded', 'detached', 'empty'])

const NONE: ReadonlySet<string> = new Set()

/** What a still depicts: when any of it changes, the still is stale. */
export type StillSource = {
  html: string
  viewport: CanvasViewport
  height: number
  /** The artboard's width in page px. */
  width?: number
}

export type ArtboardStillEntry = FrameStill & { source: StillSource }

export function sameStillSource(a: StillSource | undefined, b: StillSource | undefined) {
  return samePage(a, b) && a?.height === b?.height
}

/** The same content on the same screen, whatever height it had. */
function samePage(a: Omit<StillSource, 'height'> | undefined, b: typeof a) {
  return Boolean(a && b && a.viewport === b.viewport && a.width === b.width && a.html === b.html)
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
  /** Live only to render its still: rendered as soon as the page has loaded. */
  urgent?: (artboardId: string) => boolean
  /** Keeps the stills beyond this page; needs {@link pageOf}. Keep it stable. */
  store?: StillStore
  /** The content of an artboard, loaded or not, to look for its still in the {@link store}. */
  pageOf?: (artboardId: string) => Omit<StillSource, 'height'> | undefined
  /** The store had the still of an artboard not loaded yet: this is the height it had. */
  onStoredHeight?: (artboardId: string, source: StillSource) => void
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
  urgent,
  store,
  pageOf,
  onStoredHeight,
}: ArtboardStillsOptions) {
  const [stills, setStills] = useState<Record<string, ArtboardStillEntry>>({})
  const stillsRef = useRef(stills)
  stillsRef.current = stills
  const [failed, setFailed] = useState<Record<string, StillSource>>({})
  const failedRef = useRef(failed)
  failedRef.current = failed
  const latest = useRef({ canvasId, live, sourceOf, send, urgent, store, pageOf, onStoredHeight })
  latest.current = { canvasId, live, sourceOf, send, urgent, store, pageOf, onStoredHeight }
  const idsRef = useRef(artboardIds)
  idsRef.current = artboardIds
  const running = useRef(false)
  // A trigger that arrived while the queue ran: it runs again at the end, or the change is lost.
  const pending = useRef(false)
  const mounted = useRef(false)
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [retry, setRetry] = useState(0)
  /** Renders in a row whose content changed meanwhile, per artboard. */
  const changes = useRef(new Map<string, number>())
  const [looking, setLooking] = useState<ReadonlySet<string>>(NONE)
  const lookedUp = useRef(new Map<string, Omit<StillSource, 'height'>>())

  const show = useCallback(
    (artboardId: string, blob: Blob, pageHeight: number, source: StillSource) => {
      const before = stillsRef.current[artboardId]?.url
      const next = {
        ...stillsRef.current,
        [artboardId]: { url: URL.createObjectURL(blob), pageHeight, source },
      }
      stillsRef.current = next
      setStills(next)
      if (before) URL.revokeObjectURL(before)
    },
    [],
  )

  const needsStill = useCallback((artboardId: string) => {
    const source = latest.current.sourceOf(artboardId)
    return source &&
      !sameStillSource(stillsRef.current[artboardId]?.source, source) &&
      !sameStillSource(failedRef.current[artboardId], source)
      ? source
      : undefined
  }, [])

  const generate = useCallback(
    async (onlyUrgent: boolean) => {
      if (running.current) {
        pending.current = true
        return
      }
      running.current = true
      pending.current = false
      let transient = false
      let changed = 0
      try {
        // One at a time: each copies the whole document inside its iframe.
        for (const artboardId of [...latest.current.live.current]) {
          if (onlyUrgent && !latest.current.urgent?.(artboardId)) continue
          if (!latest.current.live.current.has(artboardId)) continue
          const source = needsStill(artboardId)
          if (!source) continue
          const requestedCanvasId = latest.current.canvasId
          const result = await latest.current.send(artboardId, {
            type: 'thumbnail',
            width: STILL_WIDTH,
            maxHeight: STILL_MAX_HEIGHT,
            settle: STILL_SETTLE_MS,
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
          // The page grew while its fonts and images loaded: right away, but a page that never stops
          // changing backs off.
          if (!sameStillSource(latest.current.sourceOf(artboardId), source)) {
            changed = (changes.current.get(artboardId) ?? 0) + 1
            changes.current.set(artboardId, changed)
            continue
          }
          changes.current.delete(artboardId)
          const thumbnail = result?.ok ? result.thumbnail : undefined
          if (!thumbnail) {
            if (!result || TRANSIENT.has(result.error ?? '')) transient = true
            else setFailed((current) => ({ ...current, [artboardId]: source }))
            continue
          }
          const key = cacheKey(requestedCanvasId, artboardId)
          if (key) remember(key, { blob: thumbnail.blob, pageHeight: thumbnail.pageHeight, source })
          show(artboardId, thumbnail.blob, thumbnail.pageHeight, source)
          // Only a page that loaded whole: an image without its fonts would stay for good.
          const target = latest.current.store
          if (target && thumbnail.settled) {
            const { blob, pageHeight } = thumbnail
            void stillKey(source, STILL_WIDTH)
              .then(async (name) => {
                if (name) await target.put(name, { blob, pageHeight, height: source.height })
              })
              .catch(() => undefined)
          }
        }
      } finally {
        running.current = false
      }
      if ((transient || changed || pending.current) && mounted.current) {
        clearTimeout(retryTimer.current)
        const wait = changed ? Math.min(20 * 2 ** changed, STILL_RETRY_MS) : 0
        retryTimer.current = setTimeout(
          () => setRetry((count) => count + 1),
          transient ? STILL_RETRY_MS : wait,
        )
      }
    },
    [needsStill, show],
  )

  useEffect(() => {
    void trigger
    void retry
    if (paused) return
    const queued = [...latest.current.live.current].some(
      (id) => latest.current.urgent?.(id) && needsStill(id),
    )
    const timers = [setTimeout(() => void generate(false), STILL_DEBOUNCE_MS)]
    if (queued) timers.push(setTimeout(() => void generate(true), STILL_QUEUE_MS))
    return () => timers.forEach(clearTimeout)
  }, [trigger, retry, paused, generate, needsStill])

  // The store's stills, once per content: an artboard waits for the answer before it is loaded to
  // render one.
  useEffect(() => {
    void trigger
    const { store: from, pageOf: read } = latest.current
    if (!store || !from || !read) return
    const asked: string[] = []
    const drop = (artboardId: string) =>
      setLooking((current) => {
        if (!current.has(artboardId)) return current
        const next = new Set(current)
        next.delete(artboardId)
        return next
      })
    for (const artboardId of idsRef.current) {
      const page = read(artboardId)
      if (!page || samePage(lookedUp.current.get(artboardId), page)) continue
      lookedUp.current.set(artboardId, page)
      if (samePage(stillsRef.current[artboardId]?.source, page)) {
        drop(artboardId)
        continue
      }
      asked.push(artboardId)
      const done = () => {
        if (lookedUp.current.get(artboardId) === page) drop(artboardId)
      }
      const timer = setTimeout(done, STORE_WAIT_MS)
      void stillKey(page, STILL_WIDTH)
        .then((key) => (key ? from.get(key) : undefined))
        .then((found) => {
          if (!found || !mounted.current || lookedUp.current.get(artboardId) !== page) return
          // One rendered meanwhile is as new, and has this load's height.
          if (samePage(stillsRef.current[artboardId]?.source, page)) return
          const source = { ...page, height: found.height }
          show(artboardId, found.blob, found.pageHeight, source)
          latest.current.onStoredHeight?.(artboardId, source)
        })
        .catch(() => undefined)
        .finally(() => {
          clearTimeout(timer)
          if (mounted.current) done()
        })
    }
    if (asked.length) setLooking((current) => new Set([...current, ...asked]))
  }, [trigger, store, show])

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
      lookedUp.current.delete(artboardId)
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
      lookedUp.current.clear()
    }
  }, [])

  return { stills, failed, looking }
}
