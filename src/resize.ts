import type { ArtboardMeasure, ArtboardRect } from './protocol.js'

/**
 * Resizing from the selection handles (as in Figma): the pointer lives in the host app, in screen
 * px, and the element changes in page px. `x`/`y` say which side the handle pulls: -1 left/top,
 * 1 right/bottom, 0 = that axis does not change (a side handle).
 */
export type ResizeHandle = { x: -1 | 0 | 1; y: -1 | 0 | 1 }

export type ResizeSize = { width: number; height: number }

/** CSS cursor for a handle: diagonal on corners, one axis on sides. */
export function resizeCursor(handle: ResizeHandle) {
  if (handle.x === 0) return 'ns-resize'
  if (handle.y === 0) return 'ew-resize'
  return handle.x === handle.y ? 'nwse-resize' : 'nesw-resize'
}

/** Smallest side a handle allows (page px): below this the element hides under the handles. */
export const MIN_RESIZE = 8

/** Distance (screen px) at which the size snaps to a sibling or to the parent's width. */
export const RESIZE_SNAP_SCREEN = 6

/**
 * New size from a drag. `dx`/`dy` are screen px; `scale` is screen px per page px (the canvas
 * zoom), so the delta is divided by it. `keepRatio` keeps the aspect ratio of `start`: a corner
 * handle follows the axis that changed the most, a side handle carries the other axis along.
 */
export function resizedSize({
  start,
  handle,
  dx,
  dy,
  scale,
  keepRatio,
}: {
  start: ResizeSize
  handle: ResizeHandle
  dx: number
  dy: number
  scale: number
  keepRatio: boolean
}): ResizeSize {
  // An invalid zoom would divide by 0/NaN: keep the size from the start of the drag.
  if (!Number.isFinite(scale) || scale <= 0) return start
  let width = start.width + (handle.x * dx) / scale
  let height = start.height + (handle.y * dy) / scale
  if (keepRatio && start.width > 0 && start.height > 0) {
    const ratio = start.width / start.height
    const byWidth =
      handle.y === 0 ||
      (handle.x !== 0 && Math.abs(width / start.width - 1) >= Math.abs(height / start.height - 1))
    if (byWidth) height = width / ratio
    else width = height * ratio
    // The minimum applies to the smaller side; the other follows so the ratio holds.
    const grow = Math.max(MIN_RESIZE / width, MIN_RESIZE / height)
    if (grow > 1) {
      width *= grow
      height *= grow
    }
  }
  return {
    width: Math.round(Math.max(MIN_RESIZE, width)),
    height: Math.round(Math.max(MIN_RESIZE, height)),
  }
}

export type ResizeSnap = {
  size: ResizeSize
  /** Width equal to the parent's: write `100%`, not the current px. */
  fillsParent: boolean
  /** Guides to draw (page px): edges of the sibling or parent the size snapped to. */
  guides: ArtboardRect[]
}

/**
 * Simple snapping: width equal to a sibling's or to the parent's (100%), height equal to a
 * sibling's. Only the axis the handle changes snaps; with a fixed ratio one axis snaps and the
 * other follows.
 */
export function snapResize({
  size,
  start,
  handle,
  keepRatio,
  measure,
  threshold,
}: {
  size: ResizeSize
  start: ResizeSize
  handle: ResizeHandle
  keepRatio: boolean
  /** The `measure` command's answer for the element being resized. */
  measure: ArtboardMeasure | undefined
  /** Snap distance in page px (usually {@link RESIZE_SNAP_SCREEN} divided by the zoom). */
  threshold: number
}): ResizeSnap {
  const out: ResizeSnap = { size: { ...size }, fillsParent: false, guides: [] }
  if (!measure) return out
  const ratio = start.height > 0 ? start.width / start.height : 1
  const parent = measure.parent?.rect
  const near = (value: number, target: number) =>
    target > 0 && Math.abs(value - target) <= threshold

  if (handle.x !== 0) {
    if (parent && near(size.width, parent.width)) {
      out.size.width = Math.round(parent.width)
      out.fillsParent = true
      out.guides.push(
        verticalGuide(parent.x, parent),
        verticalGuide(parent.x + parent.width, parent),
      )
    } else {
      const sibling = measure.siblings.find((box) => near(size.width, box.width))
      if (sibling) {
        out.size.width = Math.round(sibling.width)
        out.guides.push(
          verticalGuide(sibling.x, sibling),
          verticalGuide(sibling.x + sibling.width, sibling),
        )
      }
    }
    if (keepRatio && out.guides.length) {
      out.size.height = Math.round(out.size.width / ratio)
      return out
    }
  }
  if (handle.y !== 0 && !(keepRatio && handle.x !== 0)) {
    const sibling = measure.siblings.find((box) => near(size.height, box.height))
    if (sibling) {
      out.size.height = Math.round(sibling.height)
      out.guides.push(
        horizontalGuide(sibling.y, sibling),
        horizontalGuide(sibling.y + sibling.height, sibling),
      )
      if (keepRatio) out.size.width = Math.round(out.size.height * ratio)
    }
  }
  return out
}

function verticalGuide(x: number, box: ArtboardRect): ArtboardRect {
  return { x, y: box.y, width: 1, height: box.height }
}

function horizontalGuide(y: number, box: ArtboardRect): ArtboardRect {
  return { x: box.x, y, width: box.width, height: 1 }
}

/**
 * What to write on the element: only the axes that changed, never `position`. In a flex parent
 * `flex: none` stops the layout from stretching/shrinking it back; `inline` becomes
 * `inline-block` (width and height do not apply to inline boxes); CSS min/max values that would
 * block the size get out of the way.
 */
export function resizeDeclarations({
  size,
  handle,
  keepRatio,
  fillsParent,
  styles,
  parentDisplay,
}: {
  size: ResizeSize
  handle: ResizeHandle
  keepRatio: boolean
  fillsParent: boolean
  /** Computed style of the element (`ArtboardNode.styles`). */
  styles: Record<string, string>
  parentDisplay: string | undefined
}): Record<string, string> {
  const out: Record<string, string> = {}
  if (handle.x !== 0 || keepRatio) {
    out.width = fillsParent ? '100%' : `${size.width}px`
    if (px(styles['max-width']) < size.width) out['max-width'] = 'none'
    if (px(styles['min-width']) > size.width) out['min-width'] = '0'
  }
  if (handle.y !== 0 || keepRatio) {
    out.height = `${size.height}px`
    if (px(styles['max-height']) < size.height) out['max-height'] = 'none'
    if (px(styles['min-height']) > size.height) out['min-height'] = '0'
  }
  if (styles.display === 'inline') out.display = 'inline-block'
  if (parentDisplay === 'flex' || parentDisplay === 'inline-flex') out.flex = 'none'
  return out
}

/** `"12.5px"` → 12.5; `none`, `auto`, `%` and empty → NaN (compares false with anything). */
function px(value: string | undefined) {
  return value && /px$/.test(value) ? Number.parseFloat(value) : Number.NaN
}
