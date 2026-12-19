// Free-hand ink: the points of a pen stroke, simplified and smoothed into a filled outline whose
// width follows the pressure. Pure math in page px of an artboard, so the host renders the live
// stroke and the bridge stores it with the same path.

/** A point of a stroke in page px, with the pen pressure (0 to 1). */
export type InkPoint = { x: number; y: number; pressure: number }

export type InkBox = { x: number; y: number; width: number; height: number }

/** Points closer than this (page px) to the last kept one are dropped. */
export const MIN_POINT_DISTANCE = 1.5
/** How far (page px) the simplified line may stray from the drawn one. */
export const SIMPLIFY_TOLERANCE = 0.5

/** Pen colors of the toolbar, as plain hex so the page shows them without the canvas CSS. */
export const SKETCH_COLORS = {
  dark: '#1f2937',
  accent: '#2563eb',
  red: '#dc2626',
} as const
export type SketchColor = keyof typeof SKETCH_COLORS

/**
 * Pen sizes: the stroke width at half pressure, in screen px at the zoom it is drawn at, so a
 * stroke looks as wide as it was drawn whether the canvas is zoomed in or out.
 */
export const SKETCH_SIZES = { thin: 3, thick: 8 } as const
export type SketchSize = keyof typeof SKETCH_SIZES

/** Pen settings of the draw tool. */
export type CanvasPen = { color: SketchColor; size: SketchSize }

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/**
 * Pressure of a pointer event. Only a pen reports a real one; a mouse says 0.5 while pressed and
 * touch is often 0 or 1, so both count as 0.5.
 */
export function pointerPressure(event: { pointerType: string; pressure: number }): number {
  if (event.pointerType !== 'pen' || !Number.isFinite(event.pressure)) return 0.5
  return clamp(event.pressure, 0, 1)
}

/** Stroke width at a pressure: `size` at 0.5, from 40% (no pressure) to 160% (full). */
export function inkWidth(size: number, pressure: number): number {
  return size * (0.4 + 1.2 * clamp(pressure, 0, 1))
}

/** Page px of a client point over an artboard: through the canvas box, camera and artboard. */
export function toArtboardPoint(
  client: { x: number; y: number },
  canvas: { left: number; top: number },
  camera: { x: number; y: number; zoom: number },
  artboard: { x: number; y: number },
): { x: number; y: number } {
  return {
    x: (client.x - canvas.left - camera.x) / camera.zoom - artboard.x,
    y: (client.y - canvas.top - camera.y) / camera.zoom - artboard.y,
  }
}

/** The artboard under a world point (its page, not its header); `undefined` = none. */
export function artboardAt<T extends { id: string; rect: InkBox }>(
  point: { x: number; y: number },
  artboards: readonly T[],
): T | undefined {
  return artboards.find(
    ({ rect }) =>
      point.x >= rect.x &&
      point.x <= rect.x + rect.width &&
      point.y >= rect.y &&
      point.y <= rect.y + rect.height,
  )
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y)

/** Adds a point unless it is closer than `min` to the last one (the jitter of a slow hand). */
export function pushPoint(points: InkPoint[], point: InkPoint, min = MIN_POINT_DISTANCE) {
  const last = points.at(-1)
  if (!last || distance(last, point) >= min) points.push(point)
  return points
}

function segmentDistance(
  point: { x: number; y: number },
  a: { x: number; y: number },
  b: { x: number; y: number },
) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const length = dx * dx + dy * dy
  if (!length) return distance(point, a)
  const t = clamp(((point.x - a.x) * dx + (point.y - a.y) * dy) / length, 0, 1)
  return distance(point, { x: a.x + t * dx, y: a.y + t * dy })
}

/**
 * Fewer points for the same line: drops points closer than `min` to the previous one, then
 * the ones within `tolerance` of a straight run (Ramer-Douglas-Peucker). Ends always stay.
 */
export function simplifyPoints(
  points: readonly InkPoint[],
  min = MIN_POINT_DISTANCE,
  tolerance = SIMPLIFY_TOLERANCE,
): InkPoint[] {
  const spaced: InkPoint[] = []
  for (const point of points) pushPoint(spaced, point, min)
  const last = points.at(-1)
  if (last && spaced.length > 1 && spaced.at(-1) !== last) spaced[spaced.length - 1] = last
  if (spaced.length < 3) return spaced
  const keep = new Uint8Array(spaced.length)
  keep[0] = 1
  keep[spaced.length - 1] = 1
  const stack: [number, number][] = [[0, spaced.length - 1]]
  while (stack.length) {
    const [from, to] = stack.pop() as [number, number]
    let farthest = -1
    let far = tolerance
    for (let i = from + 1; i < to; i++) {
      const away = segmentDistance(
        spaced[i] as InkPoint,
        spaced[from] as InkPoint,
        spaced[to] as InkPoint,
      )
      // A pressure change is kept too: it is what makes the width change along the line.
      const pressure = Math.abs(
        (spaced[i] as InkPoint).pressure - (spaced[from] as InkPoint).pressure,
      )
      const score = Math.max(away, pressure > 0.15 ? tolerance * 2 : 0)
      if (score > far) {
        far = score
        farthest = i
      }
    }
    if (farthest < 0) continue
    keep[farthest] = 1
    stack.push([from, farthest], [farthest, to])
  }
  return spaced.filter((_, index) => keep[index])
}

/** One decimal, no `-0` and no trailing `.0`: small HTML. */
export function round1(value: number): number {
  const rounded = Math.round(value * 10) / 10
  return rounded === 0 ? 0 : rounded
}

type Vec = { x: number; y: number }
const point = (value: Vec) => `${round1(value.x)} ${round1(value.y)}`

/**
 * `Q b mid(b,c) Q c mid(c,d) … L z` from the first point (already there): a smooth line through
 * the points' midpoints.
 */
function smoothRun(points: readonly Vec[]): string {
  let d = ''
  for (let i = 1; i < points.length - 1; i++) {
    const current = points[i] as Vec
    const next = points[i + 1] as Vec
    d += `Q${point(current)} ${point({ x: (current.x + next.x) / 2, y: (current.y + next.y) / 2 })}`
  }
  if (points.length > 1) d += `L${point(points.at(-1) as Vec)}`
  return d
}

/**
 * The stroke as a filled outline (`M`, `Q`, `L`, `A`, `Z`): both edges offset by half the
 * width at each point, smoothed with quadratic curves through the midpoints, with round ends.
 * A single point is a dot. Coordinates rounded to 1 decimal.
 */
export function strokeOutline(points: readonly InkPoint[], size: number): string {
  const first = points[0]
  if (!first) return ''
  const radii = points.map((entry) => inkWidth(size, entry.pressure) / 2)
  if (points.length === 1 || points.every((entry) => distance(entry, first) < 0.5)) {
    const r = round1(Math.max(...radii))
    return `M${point({ x: first.x - r, y: first.y })}A${r} ${r} 0 1 0 ${point({ x: first.x + r, y: first.y })}A${r} ${r} 0 1 0 ${point({ x: first.x - r, y: first.y })}Z`
  }
  const left: Vec[] = []
  const right: Vec[] = []
  points.forEach((current, index) => {
    const before = points[Math.max(0, index - 1)] as InkPoint
    const after = points[Math.min(points.length - 1, index + 1)] as InkPoint
    let tx = after.x - before.x
    let ty = after.y - before.y
    const length = Math.hypot(tx, ty) || 1
    tx /= length
    ty /= length
    const r = radii[index] as number
    left.push({ x: current.x - ty * r, y: current.y + tx * r })
    right.push({ x: current.x + ty * r, y: current.y - tx * r })
  })
  const endRadius = round1(radii.at(-1) as number)
  const startRadius = round1(radii[0] as number)
  // Along one edge, round cap around the end, back along the other edge, round cap at the start.
  return (
    `M${point(left[0] as Vec)}${smoothRun(left)}` +
    `A${endRadius} ${endRadius} 0 0 0 ${point(right.at(-1) as Vec)}` +
    smoothRun(right.slice().reverse()) +
    `A${startRadius} ${startRadius} 0 0 0 ${point(left[0] as Vec)}Z`
  )
}

/** Bounds of a stroke with its width, in page px, rounded out to 1 decimal. */
export function strokeBox(points: readonly InkPoint[], size: number): InkBox {
  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  for (const entry of points) {
    const r = inkWidth(size, entry.pressure) / 2
    minX = Math.min(minX, entry.x - r)
    minY = Math.min(minY, entry.y - r)
    maxX = Math.max(maxX, entry.x + r)
    maxY = Math.max(maxY, entry.y + r)
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: 0, height: 0 }
  const x = Math.floor(minX * 10) / 10
  const y = Math.floor(minY * 10) / 10
  return {
    x,
    y,
    width: round1(Math.ceil(maxX * 10) / 10 - x),
    height: round1(Math.ceil(maxY * 10) / 10 - y),
  }
}

/**
 * What the bridge stores for one stroke (`appendSketchStroke`), drawn at `zoom`: the width and
 * the simplification follow screen px.
 */
export function sketchStroke(points: readonly InkPoint[], pen: CanvasPen, zoom = 1) {
  const size = SKETCH_SIZES[pen.size] / zoom
  const simple = simplifyPoints(points, MIN_POINT_DISTANCE / zoom, SIMPLIFY_TOLERANCE / zoom)
  return {
    path: strokeOutline(simple, size),
    box: strokeBox(simple, size),
    color: SKETCH_COLORS[pen.color],
  }
}
