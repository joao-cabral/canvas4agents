// What the MCP App View shows and how tall, from the host context. No DOM here.
//
// MCP Apps hosts give `containerDimensions` with a fixed `height` (the frame is that tall: fill
// it), a `maxHeight` (the frame follows the View's `size-changed` up to it), or neither. Some say
// "no limit" with a huge `maxHeight` (5000). A host may also show the View in a panel of its own
// with no dimensions and a frame that fills the panel: the Studio then fills the frame. Every
// height but a fixed one is at least the frame's (`100vh`), so the size the View reports never
// asks the host for a smaller frame than it has.

/** A `maxHeight` at least this large, in the host's px, is no limit. */
export const UNBOUNDED_HEIGHT = 3000
/** The Studio's height in a chat when the host gives no height to fill. */
export const INLINE_STUDIO_HEIGHT = 640

export type ViewContext = {
  displayMode?: string
  availableDisplayModes?: readonly string[]
  containerDimensions?: { height?: number; maxHeight?: number } | Record<string, unknown>
}

/** The inline card (a piece of the canvas that opens the Studio), or the Studio at a CSS height. */
export type ViewLayout = { kind: 'card' } | { kind: 'studio'; height: string }

const size = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined

/**
 * The View's layout. `zoom` is the page zoom the shell undoes: the host's sizes reach the View
 * multiplied by it, so "no limit" is judged in the host's px.
 * - inline in a host that has full screen: the card.
 * - a fixed `height`: exactly that.
 * - a `maxHeight` under {@link UNBOUNDED_HEIGHT}: that, or the frame when it is taller.
 * - full screen otherwise: the frame (`100vh`).
 * - inline otherwise (no full screen to open, or a panel with no dimensions):
 *   {@link INLINE_STUDIO_HEIGHT}, or the frame when it is taller.
 */
export function viewLayout(context: ViewContext | undefined, zoom = 1): ViewLayout {
  const mode = context?.displayMode ?? 'inline'
  const modes = context?.availableDisplayModes ?? []
  if (mode !== 'fullscreen' && modes.includes('fullscreen')) return { kind: 'card' }
  const box = (context?.containerDimensions ?? {}) as { height?: unknown; maxHeight?: unknown }
  const height = size(box.height)
  if (height) return { kind: 'studio', height: `${height}px` }
  const max = size(box.maxHeight)
  if (max && max / (zoom > 0 ? zoom : 1) < UNBOUNDED_HEIGHT) {
    return { kind: 'studio', height: `max(${max}px, 100vh)` }
  }
  if (mode === 'fullscreen') return { kind: 'studio', height: '100vh' }
  return { kind: 'studio', height: `max(${INLINE_STUDIO_HEIGHT}px, 100vh)` }
}
