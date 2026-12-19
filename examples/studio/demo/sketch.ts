// A free-hand sketch as the Studio's draw tool stores it: `<svg data-component="sketch">` at the
// end of the body, its viewBox the page box it covers (page px), one filled outline per stroke.
import { noise } from './charts.js'

type Point = { x: number; y: number }

const round = (value: number) => Math.round(value * 10) / 10
const at = (point: Point) => `${round(point.x)} ${round(point.y)}`

/** A centerline turned into a filled marker stroke: both edges offset by half the width, round ends. */
export type Stroke = { d: string; edge: Point[] }

export function strokeOutline(points: readonly Point[], width: (t: number) => number): Stroke {
  const left: Point[] = []
  const right: Point[] = []
  points.forEach((point, index) => {
    const before = points[Math.max(0, index - 1)] as Point
    const after = points[Math.min(points.length - 1, index + 1)] as Point
    const length = Math.hypot(after.x - before.x, after.y - before.y) || 1
    const nx = -(after.y - before.y) / length
    const ny = (after.x - before.x) / length
    const half = width(index / Math.max(1, points.length - 1)) / 2
    left.push({ x: point.x + nx * half, y: point.y + ny * half })
    right.push({ x: point.x - nx * half, y: point.y - ny * half })
  })
  const run = (edge: readonly Point[]) => {
    let d = ''
    for (let i = 1; i < edge.length - 1; i++) {
      const current = edge[i] as Point
      const following = edge[i + 1] as Point
      d += `Q${at(current)} ${at({ x: (current.x + following.x) / 2, y: (current.y + following.y) / 2 })}`
    }
    return `${d}L${at(edge.at(-1) as Point)}`
  }
  const end = round(width(1) / 2)
  const start = round(width(0) / 2)
  return {
    d: `M${at(left[0] as Point)}${run(left)}A${end} ${end} 0 0 1 ${at(right.at(-1) as Point)}${run([...right].reverse())}A${start} ${start} 0 0 1 ${at(left[0] as Point)}Z`,
    edge: [...left, ...right],
  }
}

/** A marker's width: thinner where the pen lands and lifts, a little uneven along the way. */
const pen =
  (size: number, seed: number) =>
  (t: number): number =>
    size *
    (0.55 + 0.45 * Math.sin(Math.min(1, t * 1.15) * Math.PI) ** 0.4) *
    (1 + noise(seed, Math.round(t * 40)) * 0.08)

/**
 * A hand-drawn loop around a box: a squircle that hugs the box `margin` px outside it, a little more
 * than one turn, its edge wandering as a hand does.
 */
export function loopAround(
  box: { x: number; y: number; width: number; height: number },
  { margin = 10, seed = 3 } = {},
): Stroke {
  const cx = box.x + box.width / 2
  const cy = box.y + box.height / 2
  const rx = box.width / 2 + margin
  const ry = box.height / 2 + margin
  const points: Point[] = []
  const steps = 160
  const turn = Math.PI * 2 * 1.07
  const shape = (value: number) => Math.sign(value) * Math.abs(value) ** 0.28
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const angle = Math.PI * 1.05 + t * turn
    // The second pass lands a little outside the first; the edge wobbles slowly.
    const spread = 1 + Math.max(0, t - 0.88) * 0.06
    const wobble = Math.sin(t * 7 + seed) * 2.2 + Math.sin(t * 17 + seed * 2) * 1.1
    points.push({
      x: cx + shape(Math.cos(angle)) * rx * spread + wobble + noise(seed, i) * 0.4,
      y: cy + shape(Math.sin(angle)) * ry * spread + wobble * 0.6 + noise(seed + 1, i) * 0.4,
    })
  }
  return strokeOutline(points, pen(4.5, seed))
}

/** A curved arrow from `from` to `to`, bending to one side, with a two-stroke head. */
export function arrow(from: Point, to: Point, bend = 0.22, seed = 5): Stroke[] {
  const mx = (from.x + to.x) / 2
  const my = (from.y + to.y) / 2
  const dx = to.x - from.x
  const dy = to.y - from.y
  const control = { x: mx - dy * bend, y: my + dx * bend }
  const shaft: Point[] = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40
    shaft.push({
      x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * control.x + t ** 2 * to.x + noise(seed, i) * 0.5,
      y:
        (1 - t) ** 2 * from.y +
        2 * (1 - t) * t * control.y +
        t ** 2 * to.y +
        noise(seed + 2, i) * 0.5,
    })
  }
  const end = shaft.at(-1) as Point
  const before = shaft[shaft.length - 6] as Point
  const angle = Math.atan2(end.y - before.y, end.x - before.x)
  const head = (side: number): Point[] => {
    const a = angle + Math.PI + side * 0.5
    return Array.from({ length: 8 }, (_, i) => {
      const t = i / 7
      return { x: end.x + Math.cos(a) * 24 * t, y: end.y + Math.sin(a) * 24 * t + side * t * t * 2 }
    })
  }
  return [
    strokeOutline(shaft, pen(4.6, seed)),
    strokeOutline(head(1), pen(4.4, seed + 1)),
    strokeOutline(head(-1), pen(4.4, seed + 2)),
  ]
}

/** The sketch svg: put it as the last child of a `position: relative` body. */
export function sketchSvg(strokes: readonly Stroke[], color = '#e5484d'): string {
  const edge = strokes.flatMap((stroke) => stroke.edge)
  if (!edge.length) return ''
  const x = Math.floor(Math.min(...edge.map((point) => point.x))) - 4
  const y = Math.floor(Math.min(...edge.map((point) => point.y))) - 4
  const width = Math.ceil(Math.max(...edge.map((point) => point.x))) + 4 - x
  const height = Math.ceil(Math.max(...edge.map((point) => point.y))) + 4 - y
  return `<svg data-component="sketch" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="${x} ${y} ${width} ${height}" style="position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px;overflow:visible;pointer-events:none;z-index:2147483000">${strokes
    .map((stroke) => `<path fill="${color}" d="${stroke.d}"/>`)
    .join('')}</svg>`
}
