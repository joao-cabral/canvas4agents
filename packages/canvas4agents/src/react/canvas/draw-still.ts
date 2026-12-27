// A still with the page's own photos and web fonts. The bridge cannot draw those: its origin is
// opaque and its page may not fetch. So it hands over a copy of the page, as for an export, and the
// app fetches what the copy names (from this browser, without credentials, where the site allows
// it) and draws it. What was fetched never goes back to the page.
import type { ExportFetch, ExportSnapshot } from '../../export/svg.js'
import { fetchResource, inlineSnapshot } from '../../export/svg.js'
import { drawSvg } from './still-drawer.js'

export type StillSize = { width: number; maxHeight: number }

export type DrawnStill = { blob: Blob; width: number; pageHeight: number }

/** Most bytes of photos and fonts in one page's still. */
const MAX_BYTES = 24 * 1024 * 1024
/** A photo that does not come in this time is left out. */
const FETCH_MS = 4000
/**
 * What was fetched lately: the artboards of a canvas share their fonts and many photos. A site that
 * refused is not asked again either.
 */
const CACHE_BYTES = 48 * 1024 * 1024
const CACHE_MS = 60_000
const cache = new Map<string, { answer: ReturnType<ExportFetch>; bytes: number }>()
let cached = 0
let forget: ReturnType<typeof setTimeout> | undefined

const load: ExportFetch = (url) => {
  clearTimeout(forget)
  forget = setTimeout(() => {
    cache.clear()
    cached = 0
  }, CACHE_MS)
  const known = cache.get(url)
  if (known) return known.answer
  const entry = {
    bytes: 0,
    answer: Promise.race([
      fetchResource(url),
      new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), FETCH_MS)),
    ]),
  }
  cache.set(url, entry)
  void entry.answer.then((resource) => {
    if (cache.get(url) !== entry) return
    entry.bytes = resource?.data.length ?? 0
    cached += entry.bytes
    for (const [oldest, { bytes }] of cache) {
      if (cached <= CACHE_BYTES) break
      cache.delete(oldest)
      cached -= bytes
    }
  })
  return entry.answer
}

/** Asks for the images of a page's copy together: `inlineSnapshot` takes them one after the other. */
function preload(snapshot: ExportSnapshot) {
  const found = snapshot.body.matchAll(
    /\s(?:src|poster)="(https?:[^"]+)"|url\((?:&quot;|'|&apos;|&#39;)?(https?:[^"')&\s]+(?:&amp;[^"')&\s]+)*)/gi,
  )
  for (const [, attribute, inStyle] of found) {
    void load((attribute ?? inStyle ?? '').replace(/&amp;/g, '&'))
  }
}

/** In place of a photo that could not be fetched, at its size. */
const MISSING =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3Crect width='100%25' height='100%25' fill='%23e5e7eb'/%3E%3C/svg%3E"

/**
 * The size of an image of a page, as the bridge's `thumbnail`: past `maxHeight` the scale shrinks to
 * half the width at most, then the page is cut (`pageHeight` is what shows).
 */
export function stillSize(
  page: { width: number; height: number },
  { width, maxHeight }: StillSize,
  enlarge: boolean,
) {
  let scale = enlarge ? width / page.width : Math.min(1, width / page.width)
  if (page.height * scale > maxHeight) {
    scale = Math.max(width / 2 / page.width, maxHeight / page.height)
  }
  const height = Math.max(1, Math.min(maxHeight, Math.round(page.height * scale)))
  return {
    width: Math.max(1, Math.round(page.width * scale)),
    height,
    pageHeight: Math.min(page.height, Math.round(height / scale)),
  }
}

/** Draws a page's copy at each size, the largest first; rejects when the browser cannot. */
export async function drawSnapshot(
  snapshot: ExportSnapshot,
  sizes: readonly StillSize[],
): Promise<DrawnStill[]> {
  preload(snapshot)
  const inlined = await inlineSnapshot(snapshot, {
    maxBytes: MAX_BYTES,
    missingImage: MISSING,
    fetch: load,
  })
  const drawn: DrawnStill[] = []
  for (const size of sizes) {
    const { width, height, pageHeight } = stillSize(snapshot, size, size !== sizes.at(-1))
    // Born at its size: at the page's, the browser would draw all of it only to shrink it.
    const svg = inlined.svg.replace(
      /^<svg [^>]*>/,
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${snapshot.width} ${pageHeight}" preserveAspectRatio="none">`,
    )
    const background = snapshot.background || '#ffffff'
    drawn.push({ blob: await drawSvg({ svg, width, height, background }), width, pageHeight })
  }
  return drawn
}
