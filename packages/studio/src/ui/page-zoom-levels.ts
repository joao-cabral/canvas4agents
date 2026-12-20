// The browser's page zoom as a page can tell it, and how a change of it becomes a canvas zoom.
// No DOM here: page-zoom-shell.ts measures, this decides.

/** Chromium's page zoom levels (Cmd/Ctrl + = and - step through them), 25% to 500%. */
export const PAGE_ZOOM_LEVELS: readonly number[] = [
  0.25,
  1 / 3,
  0.5,
  2 / 3,
  0.75,
  0.8,
  0.9,
  1,
  1.1,
  1.25,
  1.5,
  1.75,
  2,
  2.5,
  3,
  4,
  5,
]

/** How far (relative) a measured zoom may be from a level and still count as that level. */
const SNAP = 0.02

/** Screen scales a display has at 100% page zoom, by platform. macOS uses whole numbers. */
const MAC_SCALES = [1, 2, 3]
const OTHER_SCALES = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3]

/** The canvas zooms by `exp(-deltaY * WHEEL_ZOOM)` for a ctrl/meta wheel (`ArtboardCanvas`). */
export const WHEEL_ZOOM = 0.01

function near(a: number, b: number, tolerance = SNAP) {
  return Math.abs(a / b - 1) <= tolerance
}

/** The zoom level `raw` measures, or `raw` itself when it is near none (a custom zoom). */
export function snapZoom(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1
  let best = raw
  let distance = Number.POSITIVE_INFINITY
  for (const level of PAGE_ZOOM_LEVELS) {
    const d = Math.abs(Math.log(raw / level))
    if (d < distance) [best, distance] = [level, d]
  }
  return near(raw, best) ? best : raw
}

/** Whether `zoom` is one of the browser's levels. */
export function isZoomLevel(zoom: number): boolean {
  return PAGE_ZOOM_LEVELS.some((level) => near(zoom, level))
}

export type PageZoomHints = {
  /** `devicePixelRatio` now: the screen's scale times the page zoom. */
  dpr: number
  /** The width the host shows the page at, in screen points (DIP), and the page's `innerWidth`. */
  panel?: { width: number; innerWidth: number }
  /** A base saved earlier (storage), if any. */
  stored?: number
  /** `outerWidth / innerWidth` of a top-level page: the page zoom in a browser window. */
  outerRatio?: number
  /** macOS: whole screen scales only. */
  mac: boolean
}

export type PageZoomBase = { base: number; source: 'panel' | 'stored' | 'outer' | 'screen' }

/**
 * The `devicePixelRatio` the page has at 100% page zoom. The page zoom persists per site, so the
 * page may start zoomed: the host's width for the page against `innerWidth` tells the zoom
 * without the screen, then a base saved earlier while it still gives a zoom level, then a browser
 * window's `outerWidth`, then the screen scale that needs the smallest zoom.
 */
export function guessBase(hints: PageZoomHints): PageZoomBase {
  const { dpr } = hints
  if (hints.panel && hints.panel.width > 0 && hints.panel.innerWidth > 0) {
    const zoom = snapZoom(hints.panel.width / hints.panel.innerWidth)
    if (isZoomLevel(zoom)) return { base: dpr / zoom, source: 'panel' }
  }
  if (hints.stored && hints.stored > 0 && isZoomLevel(dpr / hints.stored)) {
    return { base: hints.stored, source: 'stored' }
  }
  const scales = hints.mac ? MAC_SCALES : OTHER_SCALES
  if (hints.outerRatio && !near(hints.outerRatio, 1, 0.01)) {
    const zoom = snapZoom(hints.outerRatio)
    if (isZoomLevel(zoom) && scales.some((scale) => near(dpr / zoom, scale))) {
      return { base: dpr / zoom, source: 'outer' }
    }
  }
  let best = { base: dpr, cost: Number.POSITIVE_INFINITY }
  for (const scale of scales) {
    const zoom = dpr / scale
    if (!isZoomLevel(zoom)) continue
    const cost = Math.abs(Math.log(zoom))
    if (cost < best.cost) best = { base: scale, cost }
  }
  return { base: best.base, source: 'screen' }
}

/** The page zoom for a `devicePixelRatio` and its base. */
export function zoomOf(dpr: number, base: number): number {
  return snapZoom(dpr / base)
}

export type PageZoomSample = { dpr: number; innerWidth: number }

/**
 * What changed between two samples: the page zoom changes `devicePixelRatio` and `innerWidth`
 * together (the page's device pixels stay), a move to another screen only `devicePixelRatio`.
 */
export function changeOf(
  before: PageZoomSample,
  after: PageZoomSample,
): 'none' | 'zoom' | 'screen' {
  if (near(after.dpr, before.dpr, 0.001)) return 'none'
  if (near(after.innerWidth, before.innerWidth, 0.005)) return 'screen'
  return 'zoom'
}

/** A page zoom change as the canvas takes it: zoom by `ratio`, or back to 100%. */
export type PageZoomStep = { kind: 'ratio'; ratio: number } | { kind: 'reset' }

/**
 * The canvas zoom a page zoom change stands for: the same ratio, so each Cmd/Ctrl + = or - zooms
 * the canvas one step, or 100% when the page went back to 100% from further than one level
 * (Cmd/Ctrl + 0). Past 500% and 25% the page zoom stops, so there is no step.
 */
export function stepOf(from: number, to: number): PageZoomStep | undefined {
  if (near(from, to, 0.001)) return undefined
  if (to === 1) {
    const index = PAGE_ZOOM_LEVELS.indexOf(1)
    const adjacent = [PAGE_ZOOM_LEVELS[index - 1], PAGE_ZOOM_LEVELS[index + 1]].some(
      (level) => level !== undefined && near(from, level),
    )
    if (!adjacent) return { kind: 'reset' }
  }
  return { kind: 'ratio', ratio: to / from }
}

/** The ctrl/meta wheel `deltaY` that zooms the canvas by `ratio`. */
export function wheelDeltaFor(ratio: number): number {
  return -Math.log(ratio) / WHEEL_ZOOM
}
