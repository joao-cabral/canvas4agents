// How the Studio's chrome fits the width it has (a browser window, a chat's side panel). No DOM.

/** Below this width (the Studio's px) Play, Settings, Export and the agent's status go into "⋯". */
export const CHROME_MORE_BELOW = 600
/** Below this width the switchers get a row of their own, above the history and zoom pills. */
export const CHROME_TWO_ROWS_BELOW = 480
/**
 * Below this width (a chat's side panel next to a wide conversation, down to about 200 px) the
 * view toggle goes into "⋯" too, and the history and zoom pills get narrower.
 */
export const CHROME_TINY_BELOW = 300
/** The left and right margin of the pills on the canvas. */
export const CHROME_MARGIN = 12
/** The room kept between the switchers and the pills on their right. */
export const CHROME_GAP = 8

/** What may go into the "⋯" menu, in its order. */
export type ChromeMoreItem = 'view' | 'play' | 'settings' | 'export' | 'agent'

export type ChromeLayout = {
  /** What moves from the bars into "⋯" (empty: no "⋯"). */
  more: readonly ChromeMoreItem[]
  /** 2: the switchers on the first row, history and zoom on the second. */
  rows: 1 | 2
  /** The narrowest: narrower history and zoom pills. */
  tiny: boolean
}

const NARROW_MORE: readonly ChromeMoreItem[] = ['play', 'settings', 'export', 'agent']
const TINY_MORE: readonly ChromeMoreItem[] = ['view', ...NARROW_MORE]

/** The chrome's layout for the Studio's width (0 or unknown: the full layout). */
export function chromeLayout(width: number): ChromeLayout {
  if (!(width > 0) || width >= CHROME_MORE_BELOW) return { more: [], rows: 1, tiny: false }
  if (width < CHROME_TINY_BELOW) return { more: TINY_MORE, rows: 2, tiny: true }
  return { more: NARROW_MORE, rows: width < CHROME_TWO_ROWS_BELOW ? 2 : 1, tiny: false }
}

/**
 * The widest the switchers' pill may be: up to the pills on its right on one row (their left
 * edge, in the Studio's px), the whole width on a row of its own. The names shorten with an
 * ellipsis to fit, so the pills never overlap.
 */
export function switcherRoom(width: number, layout: ChromeLayout, rightPillsLeft?: number): number {
  const whole = Math.max(0, width - 2 * CHROME_MARGIN)
  if (layout.rows === 2 || rightPillsLeft === undefined || !(rightPillsLeft > 0)) return whole
  return Math.max(0, Math.min(whole, rightPillsLeft - CHROME_MARGIN - CHROME_GAP))
}
