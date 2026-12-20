// When the canvas moves to show something it did not move to by the user's hand (a thread opened
// after sending a comment, an element picked in the layers, the agent's cursor): only when the
// target is not (mostly) on screen already, and then by the least that brings it in. Centering
// it every time makes the view jump under the person's eyes.

/** A rectangle in screen px of the canvas viewport. */
export type ScreenRect = { x: number; y: number; width: number; height: number }
/** The part of the viewport a target should be in (screen px), without the bars over it. */
export type RevealArea = { left: number; top: number; right: number; bottom: number }

/** At least this share of the target (or of the area, for a target bigger than it) on screen. */
export const MOSTLY_VISIBLE = 0.6

/** Whether enough of the target is in the area that the view should stay put. */
export function mostlyVisible(rect: ScreenRect, area: RevealArea): boolean {
  const width = Math.min(rect.x + rect.width, area.right) - Math.max(rect.x, area.left)
  const height = Math.min(rect.y + rect.height, area.bottom) - Math.max(rect.y, area.top)
  if (rect.width <= 0 || rect.height <= 0) {
    // A point: inside or not.
    return (
      rect.x >= area.left && rect.x <= area.right && rect.y >= area.top && rect.y <= area.bottom
    )
  }
  if (width <= 0 || height <= 0) return false
  const areaSize = Math.max(0, area.right - area.left) * Math.max(0, area.bottom - area.top)
  const whole = Math.min(rect.width * rect.height, areaSize)
  return whole > 0 && (width * height) / whole >= MOSTLY_VISIBLE
}

/** The least shift along one axis that brings `[start, end]` into `[low, high]`. */
function shift(start: number, end: number, low: number, high: number) {
  if (end - start > high - low) {
    // Bigger than the area: its start goes to the area's start, unless it already spans it.
    if (start > low) return start - low
    if (end < high) return end - high
    return 0
  }
  if (start < low) return start - low
  if (end > high) return end - high
  return 0
}

/**
 * How far the view must move (screen px; the camera moves by the opposite) to show `rect` in
 * `area`; `undefined` when it should not move: the target is mostly visible already. Otherwise the
 * least move that brings it inside, never a jump to its center.
 */
export function panToReveal(
  rect: ScreenRect,
  area: RevealArea,
): { x: number; y: number } | undefined {
  if (mostlyVisible(rect, area)) return undefined
  const x = shift(rect.x, rect.x + rect.width, area.left, area.right)
  const y = shift(rect.y, rect.y + rect.height, area.top, area.bottom)
  return x || y ? { x, y } : undefined
}
