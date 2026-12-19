// @vitest-environment node
import { describe, expect, test } from 'vitest'
import {
  artboardAt,
  type InkPoint,
  inkWidth,
  pointerPressure,
  pushPoint,
  SKETCH_COLORS,
  simplifyPoints,
  sketchStroke,
  strokeBox,
  strokeOutline,
  toArtboardPoint,
} from './ink.js'

// The ink is what lands in the page HTML: a stroke must sit exactly where it was drawn on the
// artboard, keep its look (smooth, wider with more pressure), and stay small enough to save.

const line = (count: number, step = 1, pressure = 0.5): InkPoint[] =>
  Array.from({ length: count }, (_, index) => ({ x: index * step, y: 0, pressure }))

const numbers = (path: string) => (path.match(/-?\d+(\.\d+)?/g) ?? []).map(Number)

describe('ink', () => {
  test('drops jitter closer than 1.5 px and the points of a straight run, keeping both ends', () => {
    const points: InkPoint[] = []
    for (const point of line(10, 0.5)) pushPoint(points, point)
    expect(points.map((point) => point.x)).toEqual([0, 1.5, 3, 4.5])

    const straight = simplifyPoints(line(200, 2))
    expect(straight).toHaveLength(2)
    expect(straight[0]?.x).toBe(0)
    expect(straight[1]?.x).toBe(398)

    // A corner stays.
    const corner = simplifyPoints([
      ...line(20, 2),
      ...line(20, 2).map((p) => ({ ...p, x: 38, y: p.x + 2 })),
    ])
    expect(corner.some((point) => point.x === 38 && point.y === 0)).toBe(true)
    expect(corner.length).toBeLessThan(6)
  })

  test('the outline is one closed, valid path with smooth curves and round ends', () => {
    const wave = Array.from({ length: 30 }, (_, index) => ({
      x: index * 4,
      y: Math.sin(index / 3) * 20,
      pressure: 0.5,
    }))
    const path = strokeOutline(simplifyPoints(wave), 4)
    expect(path).toMatch(/^M[-\d. ]+(?:[QLA][-\d. ]+)+Z$/)
    expect(path).toContain('Q')
    expect(path.match(/A/g)).toHaveLength(2)
    // Coordinates are rounded to one decimal, with no NaN.
    for (const value of numbers(path)) {
      expect(Number.isFinite(value)).toBe(true)
      expect(Math.round(value * 10) / 10).toBe(value)
    }
    // A single point is a dot.
    expect(strokeOutline([{ x: 5, y: 5, pressure: 0.5 }], 4)).toBe(
      'M3 5A2 2 0 1 0 7 5A2 2 0 1 0 3 5Z',
    )
    expect(strokeOutline([], 4)).toBe('')
  })

  test('pressure sets the width: a mouse draws the pen size, a pen from 40% to 160%', () => {
    expect(pointerPressure({ pointerType: 'mouse', pressure: 0.5 })).toBe(0.5)
    expect(pointerPressure({ pointerType: 'touch', pressure: 1 })).toBe(0.5)
    expect(pointerPressure({ pointerType: 'pen', pressure: 0.9 })).toBe(0.9)
    expect(pointerPressure({ pointerType: 'pen', pressure: 7 })).toBe(1)
    expect(inkWidth(10, 0.5)).toBe(10)
    expect(inkWidth(10, 0)).toBe(4)
    expect(inkWidth(10, 1)).toBe(16)

    const light = strokeBox(line(10, 5, 0), 10)
    const heavy = strokeBox(line(10, 5, 1), 10)
    expect(light.height).toBe(4)
    expect(heavy.height).toBe(16)
    expect(heavy).toEqual({ x: -8, y: -8, width: 61, height: 16 })
  })

  test('client px become page px of the artboard under the pointer, at any zoom', () => {
    const canvas = { left: 100, top: 50 }
    const camera = { x: 40, y: 92, zoom: 0.5 }
    const artboards = [
      { id: 'home', rect: { x: 0, y: 0, width: 1280, height: 900 } },
      { id: 'about', rect: { x: 1344, y: 0, width: 1280, height: 2000 } },
    ]
    // Client (912, 192) → canvas (812, 142) → world (1544, 100): 200 px into "about".
    const world = { x: (912 - 100 - 40) / 0.5, y: (192 - 50 - 92) / 0.5 }
    const hit = artboardAt(world, artboards)
    expect(hit?.id).toBe('about')
    expect(
      toArtboardPoint({ x: 912, y: 192 }, canvas, camera, hit?.rect ?? { x: 0, y: 0 }),
    ).toEqual({ x: 200, y: 100 })
    // The gap between artboards and the headers above them are not an artboard.
    expect(artboardAt({ x: 1300, y: 10 }, artboards)).toBeUndefined()
    expect(artboardAt({ x: 10, y: -20 }, artboards)).toBeUndefined()
  })

  test('a stroke for the bridge carries its outline, box and the pen color', () => {
    const stroke = sketchStroke(line(40, 3), { color: 'red', size: 'thick' })
    expect(stroke.color).toBe(SKETCH_COLORS.red)
    expect(stroke.box).toEqual({ x: -4, y: -4, width: 125, height: 8 })
    expect(stroke.path.length).toBeLessThan(120)

    // Drawn zoomed out to 25%, it is 4× wider in page px: as wide on screen as it was drawn.
    const far = sketchStroke(line(40, 12), { color: 'dark', size: 'thick' }, 0.25)
    expect(far.box.height).toBe(32)
  })
})
