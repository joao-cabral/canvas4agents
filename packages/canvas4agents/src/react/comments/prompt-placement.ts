/** A box in canvas px: `left`, `top`, `right`, `bottom`. */
export type PromptBox = { left: number; top: number; right: number; bottom: number }

/** Where the prompt goes and how wide it is, in canvas px. */
export type PromptPlace = {
  left: number
  top: number
  width: number
  /** `below` or `above` the target; `over` when neither has room (it covers part of it). */
  side: 'below' | 'above' | 'over'
}

/** Room between the target and the field. */
export const PROMPT_GAP = 10
/** How much of a tall artboard's top the field stays under, in canvas px. */
export const PROMPT_ARTBOARD_TOP = 160

/**
 * The part of an artboard its prompt stays clear of: its header (`header` px above it) and its
 * visible top, at most `PROMPT_ARTBOARD_TOP` px of it. A short artboard is all of it.
 */
export function artboardPromptTarget(frame: PromptBox, bounds: PromptBox, header: number) {
  const visibleTop = Math.max(frame.top, bounds.top)
  return {
    left: frame.left,
    right: frame.right,
    top: frame.top - header,
    bottom: Math.max(visibleTop, Math.min(frame.bottom, visibleTop + PROMPT_ARTBOARD_TOP)),
  }
}

/**
 * Where a host's prompt field goes (`size` its natural width and its height): below the target
 * (the selected element, or the top of an artboard) and the `avoid` boxes next to it (the
 * selection bubble), else above them, else on the side with more room, clamped to `bounds` (the
 * canvas without its bars). Aligned with the target's left edge, kept inside `bounds`, and never
 * wider than them.
 */
export function promptPlacement({
  target,
  avoid = [],
  size,
  bounds,
  gap = PROMPT_GAP,
}: {
  target: PromptBox
  avoid?: readonly PromptBox[]
  size: { width: number; height: number }
  bounds: PromptBox
  gap?: number
}): PromptPlace {
  const width = Math.max(0, Math.min(size.width, bounds.right - bounds.left))
  const left = Math.max(bounds.left, Math.min(target.left, bounds.right - width))
  // The boxes next to the target (overlapping its columns) count as part of it.
  const near = avoid.filter((box) => box.right > target.left && box.left < target.right)
  const top = Math.min(target.top, ...near.map((box) => box.top))
  const bottom = Math.max(target.bottom, ...near.map((box) => box.bottom))
  const below = bottom + gap
  const above = top - gap - size.height
  const lowest = bounds.bottom - size.height
  if (below >= bounds.top && below <= lowest) return { left, top: below, width, side: 'below' }
  if (above >= bounds.top && above <= lowest) return { left, top: above, width, side: 'above' }
  // Neither side has room: on the roomier one, as close as the bounds allow.
  const roomBelow = bounds.bottom - bottom
  const roomAbove = top - bounds.top
  const wanted = roomBelow >= roomAbove ? below : above
  return {
    left,
    top: Math.max(bounds.top, Math.min(wanted, lowest)),
    width,
    side: 'over',
  }
}
