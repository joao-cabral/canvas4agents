import { type RefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ArtboardCommand, ArtboardResult } from '../../protocol.js'
import type { ArtboardStill as FrameStill } from '../frame/artboard-frame.js'
import { MAX_HEIGHT } from '../frame/viewport.js'
import type { CanvasViewport } from '../types.js'
import { drawSnapshot } from './draw-still.js'
import { type StillStore, stillKey } from './still-store.js'

/**
 * Every artboard has a small still: about a third of a desktop artboard and nearly a mobile one. A
 * tall page shrinks to half of this before being cut at the height ceiling; at worst ~1.2 Mpx (≈5 MB
 * decoded), against tens of MB for a live artboard.
 */
export const STILL_WIDTH = 400
const STILL_MAX_HEIGHT = 3000
/**
 * Those on screen larger than that also have a sharp one, at least as wide as they show in device
 * pixels. In steps, so a small change of zoom does not draw them all again.
 */
const SHARP_WIDTHS = [500, 640, 800, 1000, 1250, 1600, 2000, 2560, 3200]
/** Most pixels of a sharp still (≈80 MB decoded): past it a very tall page is less sharp. */
const SHARP_MAX_PIXELS = 20_000_000
/** Just under what a WebP holds. */
const SHARP_MAX_HEIGHT = 16_000

/** The width of the still an artboard needs on screen: {@link STILL_WIDTH}, or a sharp one's. */
export function stillWidthFor(width: number, zoom: number, pixelRatio: number): number {
  const shown = Math.ceil(width * zoom * pixelRatio)
  if (shown <= STILL_WIDTH) return STILL_WIDTH
  return SHARP_WIDTHS.find((step) => step >= shown) ?? (SHARP_WIDTHS.at(-1) as number)
}

/** Wait after the last change (edit, load, height): images and fonts still move the layout. */
export const STILL_DEBOUNCE_MS = 1500
/** The same for an artboard that is only live to render its still: others wait for its turn. */
export const STILL_QUEUE_MS = 10
/** How long the page may take to load its fonts and images before it is drawn as it is. */
const STILL_SETTLE_MS = 1500
/** The same for an artboard with nothing to show yet: it is drawn again after the others. */
const STILL_FIRST_SETTLE_MS = 30
/** A store slower than this does not hold the queue. */
const STORE_WAIT_MS = 800
/** Retry after a passing refusal (text being edited, document reloading). */
const STILL_RETRY_MS = 3000
/** Refusals that pass by themselves; the others only retry with new content. */
const TRANSIENT = new Set(['busy', 'timeout', 'not_ready', 'reloaded', 'detached', 'empty'])

const NONE: ReadonlySet<string> = new Set()
const NOTHING: Readonly<Record<string, number>> = {}

/** What a still depicts: when any of it changes, the still is stale. */
export type StillSource = {
  html: string
  viewport: CanvasViewport
  height: number
  /** The artboard's width in page px. */
  width?: number
}

export type ArtboardStillEntry = FrameStill & {
  source: StillSource
  /** Width of the image in px. */
  width?: number
  /** Drawn before the page's fonts and images came: worth drawing again. */
  partial?: boolean
}

/** An image from the bridge or the store. */
type Drawn = {
  blob: Blob
  pageHeight: number
  width?: number
  settled?: boolean
  /** Without the photos and web fonts the page has. */
  lacks?: boolean
}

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
  /**
   * The artboards on screen as stills and the width each needs ({@link stillWidthFor}). One with a
   * smaller still is in `improvable` until it is live and drawn. Keep it stable.
   */
  wanted?: Readonly<Record<string, number>>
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
  wanted = NOTHING,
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
  /** Sharp stills, only of artboards on screen. */
  const [sharps, setSharps] = useState<Record<string, ArtboardStillEntry>>({})
  const sharpsRef = useRef(sharps)
  sharpsRef.current = sharps
  /** The last attempt at a better still: one that came out no better is not tried again. */
  const [tried, setTried] = useState<Record<string, { source: StillSource; width: number }>>({})
  const improvable = useMemo(() => {
    const ids = new Set<string>()
    for (const [artboardId, width] of Object.entries(wanted)) {
      const small = stills[artboardId]
      if (!small) continue
      const sharp = sharps[artboardId]
      const enough =
        width > STILL_WIDTH
          ? sameStillSource(sharp?.source, small.source) && (sharp?.width ?? 0) >= width
          : !small.partial
      const last = tried[artboardId]
      if (enough || (last && last.width >= width && sameStillSource(last.source, small.source))) {
        continue
      }
      ids.add(artboardId)
    }
    return ids
  }, [wanted, stills, sharps, tried])
  const options = { canvasId, live, sourceOf, send, urgent, wanted, improvable, store, pageOf }
  const latest = useRef({ ...options, onStoredHeight })
  latest.current = { ...options, onStoredHeight }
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
  /** Pages whose photos or web fonts the bridge cannot draw. */
  const lacking = useRef(new Map<string, StillSource>())
  const [looking, setLooking] = useState<ReadonlySet<string>>(NONE)
  const lookedUp = useRef(new Map<string, Omit<StillSource, 'height'>>())

  /** Shows new images of an artboard together, and lets go of those they replace. */
  const show = useCallback(
    (artboardId: string, source: StillSource, images: { small?: Drawn; sharp?: Drawn }) => {
      const old: string[] = []
      const place = (
        entries: Record<string, ArtboardStillEntry>,
        { blob, pageHeight, width, settled }: Drawn,
      ) => {
        const before = entries[artboardId]?.url
        if (before) old.push(before)
        return {
          ...entries,
          [artboardId]: {
            url: URL.createObjectURL(blob),
            pageHeight,
            source,
            ...(width ? { width } : {}),
            ...(settled === false ? { partial: true } : {}),
          },
        }
      }
      if (images.small) {
        stillsRef.current = place(stillsRef.current, images.small)
        setStills(stillsRef.current)
      }
      if (images.sharp) {
        sharpsRef.current = place(sharpsRef.current, images.sharp)
        setSharps(sharpsRef.current)
      }
      for (const url of old) URL.revokeObjectURL(url)
    },
    [],
  )

  /** Keeps an image beyond the page; one without its fonts yet is drawn again next time too. */
  const keep = useCallback((source: StillSource, imageWidth: number, drawn: Drawn) => {
    const target = latest.current.store
    if (!target) return
    const { blob, pageHeight } = drawn
    void stillKey(source, imageWidth)
      .then(async (name) => {
        if (!name) return
        const partial = drawn.settled === false ? { partial: true } : {}
        await target.put(name, { blob, pageHeight, height: source.height, ...partial })
      })
      .catch(() => undefined)
  }, [])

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
        /**
         * Whether an answer about an artboard still counts: it is there, and as it was asked.
         * `drawn` is the page's height in the image: it may answer before it tells its new height.
         */
        const current = (
          artboardId: string,
          source: StillSource,
          askedOf: string | undefined,
          drawn?: number,
        ) => {
          // Removed while the bridge rendered: its cleanup already ran; a URL made now would leak.
          if (!mounted.current || !idsRef.current.includes(artboardId)) return false
          // Another canvas, or content changed while rendering: discard and let the next round
          // render the current content.
          if (latest.current.canvasId !== askedOf) {
            pending.current = true
            return false
          }
          // The page grew while its fonts and images loaded: right away, but a page that never stops
          // changing backs off.
          const grew =
            drawn !== undefined && Math.abs(drawn - Math.min(source.height, MAX_HEIGHT)) > 1
          if (grew || !sameStillSource(latest.current.sourceOf(artboardId), source)) {
            changed = (changes.current.get(artboardId) ?? 0) + 1
            changes.current.set(artboardId, changed)
            return false
          }
          changes.current.delete(artboardId)
          return true
        }
        const heightFor = (width: number) =>
          width > STILL_WIDTH
            ? Math.min(SHARP_MAX_HEIGHT, Math.floor(SHARP_MAX_PIXELS / width))
            : STILL_MAX_HEIGHT
        /** One image of an artboard as it is now; nothing when it could not be, or it changed. */
        const draw = async (
          artboardId: string,
          source: StillSource,
          width: number,
          settle: number,
        ): Promise<Drawn | undefined> => {
          const askedOf = latest.current.canvasId
          const sharp = width > STILL_WIDTH
          const result = await latest.current.send(artboardId, {
            type: 'thumbnail',
            width,
            maxHeight: heightFor(width),
            settle,
            ...(sharp ? { enlarge: true } : {}),
          })
          const thumbnail = result?.ok ? result.thumbnail : undefined
          if (!current(artboardId, source, askedOf, thumbnail?.fullHeight)) return undefined
          if (!thumbnail) {
            if (!result || TRANSIENT.has(result.error ?? '')) transient = true
            else if (!sharp) setFailed((entries) => ({ ...entries, [artboardId]: source }))
            else setTried((entries) => ({ ...entries, [artboardId]: { source, width } }))
            return undefined
          }
          return thumbnail
        }
        /** The same images with the page's photos and web fonts; nothing when they cannot be. */
        const drawWhole = async (
          artboardId: string,
          source: StillSource,
          widths: readonly number[],
        ): Promise<Drawn[] | undefined> => {
          const askedOf = latest.current.canvasId
          const result = await latest.current.send(artboardId, {
            type: 'exportSnapshot',
            settle: STILL_SETTLE_MS,
          })
          const snapshot = result?.ok ? result.exportSnapshot : undefined
          if (!snapshot || !current(artboardId, source, askedOf, snapshot.height)) return undefined
          try {
            const sizes = widths.map((width) => ({ width, maxHeight: heightFor(width) }))
            const images = await drawSnapshot(snapshot, sizes)
            if (!current(artboardId, source, askedOf)) return undefined
            return images.map((image) => ({ ...image, settled: snapshot.settled !== false }))
          } catch {
            // A browser that does not give such an image back (Safari): the bridge's will do.
            return undefined
          }
        }
        /** The images an artboard needs, `widths` from the largest; the same number or none. */
        const drawAll = async (
          artboardId: string,
          source: StillSource,
          widths: readonly number[],
        ): Promise<Drawn[] | undefined> => {
          if (samePage(lacking.current.get(artboardId), source)) {
            const whole = await drawWhole(artboardId, source, widths)
            if (whole) return whole
          }
          const images: Drawn[] = []
          for (const width of widths) {
            const image = await draw(artboardId, source, width, STILL_SETTLE_MS)
            if (!image) return undefined
            images.push(image)
            if (image.lacks && !samePage(lacking.current.get(artboardId), source)) {
              lacking.current.set(artboardId, source)
              const whole = await drawWhole(artboardId, source, widths)
              if (whole) return whole
            }
          }
          return images
        }
        const showSmall = (
          artboardId: string,
          source: StillSource,
          small: Drawn,
          sharp?: Drawn,
        ) => {
          const key = cacheKey(latest.current.canvasId, artboardId)
          if (key) remember(key, { blob: small.blob, pageHeight: small.pageHeight, source })
          show(artboardId, source, { small, ...(sharp ? { sharp } : {}) })
        }
        // One at a time: each copies the whole document inside its iframe.
        for (const artboardId of [...latest.current.live.current]) {
          const urgentHere = Boolean(latest.current.urgent?.(artboardId))
          if (onlyUrgent && !urgentHere) continue
          if (!latest.current.live.current.has(artboardId)) continue
          const width = (urgentHere && latest.current.wanted[artboardId]) || STILL_WIDTH
          const stale = needsStill(artboardId)
          const source = stale ?? latest.current.sourceOf(artboardId)
          if (!source) continue
          const shown = stillsRef.current[artboardId]
          if (stale && !(urgentHere && shown)) {
            const settle = urgentHere ? STILL_FIRST_SETTLE_MS : STILL_SETTLE_MS
            const image = await draw(artboardId, source, STILL_WIDTH, settle)
            if (image) {
              if (image.lacks) lacking.current.set(artboardId, source)
              const small = image.lacks ? { ...image, settled: false } : image
              keep(source, STILL_WIDTH, small)
              showSmall(artboardId, source, small)
            }
          } else if (stale || (urgentHere && latest.current.improvable.has(artboardId))) {
            // What it shows stays until the better image is ready; a changed page changes both.
            const isSharp = width > STILL_WIDTH
            const widths = isSharp ? [width] : []
            if (!isSharp || stale || shown?.partial) widths.push(STILL_WIDTH)
            const images = await drawAll(artboardId, source, widths)
            if (images) {
              for (const [index, image] of images.entries())
                keep(source, widths[index] as number, image)
              const sharp = isSharp ? images[0] : undefined
              const small = widths.at(-1) === STILL_WIDTH ? images.at(-1) : undefined
              if (small) showSmall(artboardId, source, small, sharp)
              else if (sharp) show(artboardId, source, { sharp })
              setTried((entries) => ({ ...entries, [artboardId]: { source, width } }))
            }
          }
          if (!mounted.current) return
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
    [needsStill, show, keep],
  )

  useEffect(() => {
    void trigger
    void retry
    if (paused) return
    const queued = [...latest.current.live.current].some(
      (id) => latest.current.urgent?.(id) && (needsStill(id) || improvable.has(id)),
    )
    const timers = [setTimeout(() => void generate(false), STILL_DEBOUNCE_MS)]
    if (queued) timers.push(setTimeout(() => void generate(true), STILL_QUEUE_MS))
    return () => timers.forEach(clearTimeout)
  }, [trigger, retry, paused, generate, needsStill, improvable])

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
          show(artboardId, source, { small: { ...found, settled: !found.partial } })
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

  // The same for the sharp ones, when the artboard comes on screen at that size.
  const lookedUpSharp = useRef(new Map<string, { source: StillSource; width: number }>())
  useEffect(() => {
    const from = store
    if (!from) return
    for (const artboardId of improvable) {
      const width = latest.current.wanted[artboardId] ?? 0
      const source = stillsRef.current[artboardId]?.source
      const last = lookedUpSharp.current.get(artboardId)
      if (width <= STILL_WIDTH || !source) continue
      if (last?.width === width && sameStillSource(last.source, source)) continue
      const asked = { source, width }
      lookedUpSharp.current.set(artboardId, asked)
      setLooking((current) => new Set(current).add(artboardId))
      const done = () => {
        if (!mounted.current || lookedUpSharp.current.get(artboardId) !== asked) return
        setLooking((current) => {
          const next = new Set(current)
          next.delete(artboardId)
          return next
        })
      }
      const timer = setTimeout(done, STORE_WAIT_MS)
      void stillKey(source, width)
        .then((key) => (key ? from.get(key) : undefined))
        .then((found) => {
          const isWanted = (latest.current.wanted[artboardId] ?? 0) === width
          const current = stillsRef.current[artboardId]?.source
          if (!found || !mounted.current || !isWanted || !sameStillSource(current, source)) return
          if (found.height !== source.height) return
          if (found.partial) return
          show(artboardId, source, { sharp: { ...found, width } })
        })
        .catch(() => undefined)
        .finally(() => {
          clearTimeout(timer)
          done()
        })
    }
  }, [improvable, store, show])

  // Off the screen, or small on it: the sharp still goes (the store has it).
  useEffect(() => {
    const gone = Object.entries(sharpsRef.current).filter(
      ([artboardId]) => (wanted[artboardId] ?? 0) <= STILL_WIDTH,
    )
    if (!gone.length) return
    const next = { ...sharpsRef.current }
    for (const [artboardId, entry] of gone) {
      URL.revokeObjectURL(entry.url)
      delete next[artboardId]
      lookedUpSharp.current.delete(artboardId)
    }
    sharpsRef.current = next
    setSharps(next)
    setTried((current) => {
      const left = { ...current }
      for (const [artboardId] of gone) delete left[artboardId]
      return left
    })
  }, [wanted])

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
      lacking.current.delete(artboardId)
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
      for (const entry of Object.values(sharpsRef.current)) URL.revokeObjectURL(entry.url)
      stillsRef.current = {}
      sharpsRef.current = {}
      setSharps({})
      lookedUp.current.clear()
      lookedUpSharp.current.clear()
    }
  }, [])

  return { stills, sharps, failed, looking, improvable }
}
