import type { CanvasViewport } from '../types.js'

/** Desktop width when an artboard does not set one. */
export const DEFAULT_WIDTH = 1280
/** Width of every artboard on the mobile screen. */
export const MOBILE_WIDTH = 390
/** Ceiling of a measured artboard height (a runaway `100vh` loop stops here). */
export const MAX_HEIGHT = 20_000
const MIN_HEIGHT = 200

const DESKTOP_VIEW_HEIGHT = 900
const MOBILE_VIEW_HEIGHT = 844

/** Screen height the page's `vh` units are pinned to, and the height before the first measure. */
export function viewHeight(viewport: CanvasViewport) {
  return viewport === 'mobile' ? MOBILE_VIEW_HEIGHT : DESKTOP_VIEW_HEIGHT
}

export function artboardWidth(width: number | undefined, viewport: CanvasViewport) {
  return viewport === 'mobile' ? MOBILE_WIDTH : (width ?? DEFAULT_WIDTH)
}

/** The fixed height, else the bridge's measure, else the screen height until the first measure. */
export function artboardHeight(
  fixed: number | undefined,
  measured: number | undefined,
  viewport: CanvasViewport,
) {
  if (fixed) return fixed
  return Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, measured ?? viewHeight(viewport)))
}
