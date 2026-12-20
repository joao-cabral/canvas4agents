// How the canvas's tool dock (the toolbar at the bottom) fits a narrow canvas. No DOM.

/**
 * Room kept on each side of the dock before it folds: more than its 8 px of CSS margin, so a
 * host's frame a few px wider than what it shows (or a font a bit wider) never cuts its ends.
 */
export const DOCK_MARGIN = 24

/**
 * Whether the dock folds its insert tools into one "Insert" menu: when the full dock (measured
 * once at full size) does not fit the canvas's width with {@link DOCK_MARGIN} on each side.
 * Unknown widths (0) keep the full dock.
 */
export function dockCompact(canvasWidth: number, fullDockWidth: number): boolean {
  if (!(canvasWidth > 0) || !(fullDockWidth > 0)) return false
  return fullDockWidth + 2 * DOCK_MARGIN > canvasWidth
}
