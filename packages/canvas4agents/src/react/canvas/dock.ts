// How the canvas's tool dock (the toolbar at the bottom) fits a narrow canvas. No DOM.

/**
 * Room kept on each side of the dock before it folds further: more than its 8 px of CSS margin,
 * so a host's frame a few px wider than what it shows (or a font a bit wider) never cuts its ends.
 */
export const DOCK_MARGIN = 24

/**
 * - `full`: every tool.
 * - `compact`: the insert tools fold into one "Insert" menu.
 * - `tiny`: the hand and the pen go into that menu too, and the dock drops its separators (a
 *   canvas about 200 px wide, a chat's side panel next to a wide conversation).
 */
export type DockLevel = 'full' | 'compact' | 'tiny'

/** The dock's natural width at each level, as measured (unknown until shown at that level). */
export type DockWidths = { full?: number; compact?: number }

const fits = (width: number | undefined, canvasWidth: number) =>
  width !== undefined && width + 2 * DOCK_MARGIN <= canvasWidth

/**
 * The fullest level that fits the canvas with {@link DOCK_MARGIN} on each side. A level not
 * measured yet is tried (it is measured once shown); unknown canvas widths keep the full dock.
 */
export function dockLevel(canvasWidth: number, widths: DockWidths): DockLevel {
  if (!(canvasWidth > 0) || widths.full === undefined || fits(widths.full, canvasWidth)) {
    return 'full'
  }
  if (widths.compact === undefined || fits(widths.compact, canvasWidth)) return 'compact'
  return 'tiny'
}
