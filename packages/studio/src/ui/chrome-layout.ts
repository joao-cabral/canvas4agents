// How the Studio's chrome fits the width it has (a browser window, a chat's side panel). No DOM.

/** Below this width (the Studio's px) Play, Settings, Export and the agent's status go into "⋯". */
export const CHROME_MORE_BELOW = 600
/**
 * Below this width the top chrome is one pill on one row: the switchers and "⋯", which holds
 * everything else (undo and redo, the zoom, the view, Preview, Settings, Export, the agent).
 */
export const CHROME_ONE_PILL_BELOW = 480
/** The left and right margin of the pills on the canvas. */
export const CHROME_MARGIN = 12
/** The room kept between the switchers and the pills on their right. */
export const CHROME_GAP = 8

/** What may go into the "⋯" menu, in its order. */
export type ChromeMoreItem = 'history' | 'zoom' | 'view' | 'play' | 'settings' | 'export' | 'agent'

export type ChromeLayout = {
  /** What moves from the bars into "⋯" (empty: no "⋯"). */
  more: readonly ChromeMoreItem[]
  /** One pill: the switchers and "⋯", with no history or zoom pill. */
  onePill: boolean
}

const NARROW_MORE: readonly ChromeMoreItem[] = ['play', 'settings', 'export', 'agent']
const ONE_PILL_MORE: readonly ChromeMoreItem[] = ['history', 'zoom', 'view', ...NARROW_MORE]

/** The chrome's layout for the Studio's width (0 or unknown: the full layout). */
export function chromeLayout(width: number): ChromeLayout {
  if (!(width > 0) || width >= CHROME_MORE_BELOW) return { more: [], onePill: false }
  if (width < CHROME_ONE_PILL_BELOW) return { more: ONE_PILL_MORE, onePill: true }
  return { more: NARROW_MORE, onePill: false }
}

/**
 * The widest the switchers' pill may be: up to the pills on its right (their left edge, in the
 * Studio's px), or the whole width when it is the only one. The names shorten with an ellipsis
 * to fit, so the pills never overlap.
 */
export function switcherRoom(width: number, layout: ChromeLayout, rightPillsLeft?: number): number {
  const whole = Math.max(0, width - 2 * CHROME_MARGIN)
  if (layout.onePill || rightPillsLeft === undefined || !(rightPillsLeft > 0)) return whole
  return Math.max(0, Math.min(whole, rightPillsLeft - CHROME_MARGIN - CHROME_GAP))
}
