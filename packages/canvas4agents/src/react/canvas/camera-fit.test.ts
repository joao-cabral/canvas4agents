import { describe, expect, test } from 'vitest'
import {
  type CameraHold,
  FIT,
  type FitOptions,
  fitSpan,
  gridFitHeight,
  KEEP_VISIBLE,
  keepVisible,
  panHold,
  pinHold,
  resolveCamera,
} from './camera-fit.js'

// A host's frame often settles after the first paint (a chat card that becomes a 370 px side
// panel): the camera must fit the frame it ends up in, until the person moves it.
const options: FitOptions = { padding: 32, top: 92, minZoom: 0.02, maxZoom: 8 }
const world = { width: 2624, height: 4000 }

describe('fitSpan', () => {
  test('fits the width with padding, centered, at the top, never above 100%', () => {
    expect(fitSpan({ width: 370, height: 1000 }, { left: 0, width: 1280 }, options)).toEqual({
      zoom: (370 - 64) / 1280,
      x: 32,
      y: 92,
    })
    const small = fitSpan({ width: 900, height: 600 }, { left: 0, width: 400 }, options)
    expect(small.zoom).toBe(1)
    expect(small.x).toBe((900 - 400) / 2)
  })

  test('a span further right moves the camera left by its offset', () => {
    const camera = fitSpan({ width: 370, height: 1000 }, { left: 1344, width: 1280 }, options)
    expect(camera.x).toBeCloseTo(32 - 1344 * camera.zoom)
  })

  test('an unmeasured canvas gets a neutral camera', () => {
    expect(fitSpan({ width: 0, height: 0 }, { left: 0, width: 1280 }, options)).toEqual({
      x: 32,
      y: 92,
      zoom: 1,
    })
  })
})

describe('the camera refits until the person moves it', () => {
  const card = { width: 700, height: 420 }
  const panel = { width: 370, height: 1000 }

  test('the fit follows the canvas size', () => {
    const before = resolveCamera(FIT, card, world, options)
    const after = resolveCamera(FIT, panel, world, options)
    expect(after).toEqual(fitSpan(panel, { left: 0, width: world.width }, options))
    expect(after.zoom).toBeLessThan(before.zoom)
  })

  test('pinned (the agent adds artboards) it keeps the same span but still follows the size', () => {
    const pinned = pinHold(FIT, 1280)
    expect(resolveCamera(pinned, panel, world, options)).toEqual(
      fitSpan(panel, { left: 0, width: 1280 }, options),
    )
    // A wider world (a new artboard) does not zoom it out.
    expect(resolveCamera(pinned, panel, { ...world, width: 5000 }, options).zoom).toBe(
      (370 - 64) / 1280,
    )
  })

  test('a program pan (following the agent) is kept, in world px, across a resize', () => {
    const zoom = resolveCamera(FIT, card, world, options).zoom
    const panned = panHold(FIT, -100, -50, zoom, world.width)
    expect(panned.kind).toBe('span')
    const fitted = resolveCamera(FIT, panel, world, options)
    const moved = resolveCamera(panned, panel, world, options)
    expect(moved.zoom).toBe(fitted.zoom)
    expect(moved.x).toBeCloseTo(fitted.x - (100 / zoom) * fitted.zoom)
    expect(moved.y).toBeCloseTo(fitted.y - (50 / zoom) * fitted.zoom)
  })

  test("the person's camera is kept as it is", () => {
    const hold: CameraHold = { kind: 'user', camera: { x: 10, y: 20, zoom: 0.5 } }
    expect(resolveCamera(hold, card, world, options)).toEqual({ x: 10, y: 20, zoom: 0.5 })
    expect(resolveCamera(hold, panel, world, options)).toEqual({ x: 10, y: 20, zoom: 0.5 })
    expect(pinHold(hold, 1280)).toBe(hold)
    expect(panHold(hold, 5, -5, 0.5, 1280)).toEqual({
      kind: 'user',
      camera: { x: 15, y: 15, zoom: 0.5 },
    })
  })
})

describe('keepVisible', () => {
  test('brings back a world that a smaller canvas left off screen', () => {
    const camera = { x: 600, y: 20, zoom: 0.1 }
    expect(keepVisible(camera, { width: 370, height: 1000 }, world).x).toBe(370 - KEEP_VISIBLE)
    const above = { x: 0, y: -1000, zoom: 0.1 }
    expect(keepVisible(above, { width: 370, height: 1000 }, world).y).toBe(KEEP_VISIBLE - 400)
  })

  test('leaves a camera with the world in view alone', () => {
    const camera = { x: 32, y: 92, zoom: 0.2 }
    expect(keepVisible(camera, { width: 370, height: 1000 }, world)).toBe(camera)
  })
})

describe('a grid of rows', () => {
  const box = { width: 1400, height: 900 }

  test('fitHeight: down to the first screen of the lowest artboard, never past the content', () => {
    // One row: none (the width alone).
    expect(
      gridFitHeight(
        [
          { top: 0, height: 4200 },
          { top: 0, height: 500 },
        ],
        800,
      ),
    ).toBeUndefined()
    // A tall Home, A and B stacked next to it: B's top (980) and its first screen.
    const stacked = [
      { top: 0, height: 4200 },
      { top: 0, height: 500 },
      { top: 980, height: 500 },
    ]
    expect(gridFitHeight(stacked, 800)).toBe(1780)
    // Short artboards: their bottom.
    expect(
      gridFitHeight(
        [
          { top: 0, height: 300 },
          { top: 780, height: 300 },
        ],
        800,
      ),
    ).toBe(1080)
  })

  test('a narrow panel still fits the width of a stacked grid', () => {
    const narrow = { width: 240, height: 900 }
    const grid = { width: 4408, height: 4200, fitHeight: 1780 }
    const camera = resolveCamera(FIT, narrow, grid, options)
    expect(camera.zoom).toBeCloseTo((240 - 64) / 4408)
    expect(camera.x).toBe(32)
  })

  test('a fit of several rows also fits their height (fitHeight); one row fits its width', () => {
    const one = resolveCamera(FIT, box, world, options)
    const rows = resolveCamera(FIT, box, { ...world, fitHeight: 3000 }, options)
    expect(one.zoom).toBeCloseTo((1400 - 64) / 2624)
    expect(rows.zoom).toBeCloseTo((900 - 92 - 32) / 3000)
    expect(rows.y).toBe(92)
  })

  test('pinning a fit of rows keeps the same camera', () => {
    const grid = { ...world, fitHeight: 3000 }
    const fitted = resolveCamera(FIT, box, grid, options)
    expect(resolveCamera(pinHold(FIT, grid), box, grid, options)).toEqual(fitted)
  })

  test('a span offset down shows a lower row at the top', () => {
    const hold: CameraHold = {
      kind: 'span',
      span: { left: 0, width: 1280 },
      offset: { x: 0, y: 1500 },
    }
    const camera = resolveCamera(hold, box, world, options)
    expect(camera.y).toBeCloseTo(92 - 1500 * camera.zoom)
  })
})
