// Which camera the canvas shows, and how it follows a canvas that changes size. No DOM.
//
// Until the person moves the camera (wheel, pinch, drag, zoom keys or menu), it is fitted to the
// canvas and refitted whenever the canvas changes size: a host's frame often settles after the
// first paint (a card that becomes a side panel, a height rule, a page zoom). What a program does
// meanwhile (keep the artboards where they are while the agent adds some, show an artboard,
// follow the agent's cursor) is kept as a span of the world and an offset, so it refits too.
// Once the person moves it, the camera is theirs: a resize only keeps the artboards in view.

import type { CanvasCamera } from './camera.js'

export type FitBox = { width: number; height: number }

/**
 * World px shown across the canvas: from `left`, `width` wide; with `height`, also at most that
 * many world px down from the top line (rows of a grid).
 */
export type CameraSpan = { left: number; width: number; height?: number }

/** The world, from 0, 0; `fitHeight`: world px down a fit shows (none: it fits the width only). */
export type FitWorld = FitBox & { fitHeight?: number }

export type CameraHold =
  /** Fits every artboard: follows the canvas size and new artboards. */
  | { kind: 'fit' }
  /** Fits `span`, moved by `offset` world px: follows the canvas size only. */
  | { kind: 'span'; span: CameraSpan; offset: { x: number; y: number } }
  /** The person's camera: kept as it is. */
  | { kind: 'user'; camera: CanvasCamera }

export type FitOptions = {
  /** Room at the sides, in screen px. */
  padding: number
  /** Where the world's top line goes (the bars and the artboards' headers above it). */
  top: number
  minZoom: number
  maxZoom: number
}

/**
 * World px down a fit of a grid shows (`FitWorld.fitHeight`). Its columns are stacks: a fit shows
 * every artboard's top, down to the top of the lowest one (the last of its column) and its first
 * `rowHeight` px, never past the content's bottom. One row (every artboard at the top): none, a
 * fit takes the width alone and tall pages scroll.
 */
export function gridFitHeight(
  items: readonly { top: number; height: number }[],
  rowHeight: number,
): number | undefined {
  const lastTop = items.reduce((top, item) => Math.max(top, item.top), 0)
  if (!(lastTop > 0)) return undefined
  const bottom = items.reduce((end, item) => Math.max(end, item.top + item.height), 0)
  return Math.min(lastTop + rowHeight, bottom)
}

/** Screen px of a world that must stay on screen after a resize. */
export const KEEP_VISIBLE = 48

export const FIT: CameraHold = { kind: 'fit' }

const clamp = (zoom: number, options: FitOptions) =>
  Math.min(options.maxZoom, Math.max(options.minZoom, zoom))

/** The camera that shows `span` across the canvas, centered, at the top, never above 100%. */
export function fitSpan(box: FitBox, span: CameraSpan, options: FitOptions): CanvasCamera {
  if (!(box.width > 0) || !(span.width > 0)) return { x: options.padding, y: options.top, zoom: 1 }
  const across = (box.width - options.padding * 2) / span.width
  const down =
    span.height && span.height > 0 && box.height > 0
      ? (box.height - options.top - options.padding) / span.height
      : Number.POSITIVE_INFINITY
  const zoom = clamp(Math.min(1, across, down > 0 ? down : across), options)
  return {
    zoom,
    x: Math.max(options.padding, (box.width - span.width * zoom) / 2) - span.left * zoom,
    y: options.top,
  }
}

/**
 * A camera moved so the world (`world`, from 0, 0) keeps at least {@link KEEP_VISIBLE} px on
 * screen each way: a canvas that shrank never loses every artboard.
 */
export function keepVisible(camera: CanvasCamera, box: FitBox, world: FitBox): CanvasCamera {
  if (!(box.width > 0) || !(box.height > 0) || !(world.width > 0)) return camera
  const keep = (start: number, size: number, room: number) => {
    const margin = Math.min(KEEP_VISIBLE, size / 2, room / 2)
    if (start + size < margin) return margin - size
    if (start > room - margin) return room - margin
    return start
  }
  const x = keep(camera.x, world.width * camera.zoom, box.width)
  const y = keep(camera.y, Math.max(1, world.height) * camera.zoom, box.height)
  return x === camera.x && y === camera.y ? camera : { ...camera, x, y }
}

/** The camera to show for `hold` in a canvas of `box`, with a world of `world`. */
export function resolveCamera(
  hold: CameraHold,
  box: FitBox,
  world: FitWorld,
  options: FitOptions,
): CanvasCamera {
  if (hold.kind === 'user') return keepVisible(hold.camera, box, world)
  if (hold.kind === 'fit') return fitSpan(box, fitSpanOf(world), options)
  const fitted = fitSpan(box, hold.span, options)
  return {
    zoom: fitted.zoom,
    x: fitted.x - hold.offset.x * fitted.zoom,
    y: fitted.y - hold.offset.y * fitted.zoom,
  }
}

/** The span a fit of `world` shows. */
function fitSpanOf(world: FitWorld): CameraSpan {
  return world.fitHeight
    ? { left: 0, width: world.width, height: world.fitHeight }
    : { left: 0, width: world.width }
}

/**
 * Keep the artboards where they are while more are added: a fit becomes a span of the world
 * (`world`, or its width alone).
 */
export function pinHold(hold: CameraHold, world: number | FitWorld): CameraHold {
  const span = fitSpanOf(typeof world === 'number' ? { width: world, height: 0 } : world)
  return hold.kind === 'fit' ? { kind: 'span', span, offset: { x: 0, y: 0 } } : hold
}

/**
 * A program moved the view by (`dx`, `dy`) screen px at `zoom` (following the agent): the
 * person's camera moves; otherwise the offset does, and the canvas keeps refitting.
 */
export function panHold(
  hold: CameraHold,
  dx: number,
  dy: number,
  zoom: number,
  world: number | FitWorld,
): CameraHold {
  if (hold.kind === 'user') {
    const { camera } = hold
    return { kind: 'user', camera: { ...camera, x: camera.x + dx, y: camera.y + dy } }
  }
  const span = pinHold(hold, world)
  if (span.kind !== 'span' || !(zoom > 0)) return span
  return {
    ...span,
    offset: { x: span.offset.x - dx / zoom, y: span.offset.y - dy / zoom },
  }
}
