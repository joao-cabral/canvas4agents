import { describe, expect, test } from 'vitest'
import {
  changeOf,
  guessBase,
  isZoomLevel,
  PAGE_ZOOM_LEVELS,
  snapZoom,
  stepOf,
  wheelDeltaFor,
  zoomOf,
} from './page-zoom-levels.js'

// A host that zooms the whole page leaves the page only `devicePixelRatio` and `innerWidth` to
// tell the zoom by: the shell must read the right level, tell a zoom from a move to another
// screen, and turn each step into the same canvas zoom.

describe('page zoom levels', () => {
  test('a measured zoom snaps to the browser level it is near', () => {
    expect(snapZoom(1.249)).toBe(1.25)
    expect(snapZoom(0.333)).toBe(1 / 3)
    expect(snapZoom(2.02)).toBe(2)
    // A custom zoom stays as measured.
    expect(snapZoom(1.37)).toBe(1.37)
    expect(snapZoom(Number.NaN)).toBe(1)
    expect(snapZoom(0)).toBe(1)
  })

  test('the levels go from 25% to 500%', () => {
    expect(PAGE_ZOOM_LEVELS[0]).toBe(0.25)
    expect(PAGE_ZOOM_LEVELS.at(-1)).toBe(5)
    expect(isZoomLevel(5)).toBe(true)
    expect(isZoomLevel(6)).toBe(false)
    expect(isZoomLevel(0.2)).toBe(false)
  })

  test('the zoom is devicePixelRatio over the base', () => {
    expect(zoomOf(2.2, 2)).toBe(1.1)
    expect(zoomOf(1.5, 2)).toBe(0.75)
    expect(zoomOf(2, 2)).toBe(1)
  })
})

describe('the base (devicePixelRatio at 100%)', () => {
  test("the host's width for the page comes first: the page may start zoomed", () => {
    // A 800 pt panel showing 640 CSS px: 125%.
    expect(guessBase({ dpr: 2.5, panel: { width: 800, innerWidth: 640 }, mac: true })).toEqual({
      base: 2,
      source: 'panel',
    })
  })

  test('a saved base is used while it still gives a zoom level', () => {
    expect(guessBase({ dpr: 3, stored: 2, mac: true })).toEqual({ base: 2, source: 'stored' })
    // 2.9 / 2 is no level: the saved base is stale (another screen).
    expect(guessBase({ dpr: 2.9, stored: 2, mac: false }).source).not.toBe('stored')
  })

  test('without storage (a sandbox) the base is still found', () => {
    expect(guessBase({ dpr: 2, stored: undefined, mac: true })).toEqual({
      base: 2,
      source: 'screen',
    })
  })

  test("a browser window's outer width tells its zoom", () => {
    expect(guessBase({ dpr: 2.5, outerRatio: 1.25, mac: true })).toEqual({
      base: 2,
      source: 'outer',
    })
    // A ratio of 1 says nothing.
    expect(guessBase({ dpr: 2, outerRatio: 1, mac: true }).source).toBe('screen')
  })

  test('else the screen scale that needs the smallest zoom', () => {
    // macOS: whole scales; 2.2 is a Retina screen at 110%.
    expect(guessBase({ dpr: 2.2, mac: true })).toEqual({ base: 2, source: 'screen' })
    // Elsewhere 1.5 is a screen scale of its own.
    expect(guessBase({ dpr: 1.5, mac: false })).toEqual({ base: 1.5, source: 'screen' })
    // On macOS it is a Retina screen at 75% (closer to 100% than 150% on a 1x screen).
    expect(guessBase({ dpr: 1.5, mac: true })).toEqual({ base: 2, source: 'screen' })
  })
})

describe('a change of devicePixelRatio', () => {
  test('with innerWidth changing is a zoom step', () => {
    expect(changeOf({ dpr: 2, innerWidth: 1000 }, { dpr: 2.2, innerWidth: 909 })).toBe('zoom')
  })

  test('with innerWidth unchanged is another screen', () => {
    expect(changeOf({ dpr: 2, innerWidth: 1000 }, { dpr: 1, innerWidth: 1000 })).toBe('screen')
  })

  test('without one is nothing', () => {
    expect(changeOf({ dpr: 2, innerWidth: 1000 }, { dpr: 2, innerWidth: 700 })).toBe('none')
  })
})

describe('the canvas step', () => {
  test('each page zoom step zooms the canvas by the same ratio', () => {
    expect(stepOf(1, 1.1)).toEqual({ kind: 'ratio', ratio: 1.1 })
    expect(stepOf(1.25, 1.1)).toEqual({ kind: 'ratio', ratio: 1.1 / 1.25 })
    // One level back to 100% is an ordinary step.
    expect(stepOf(0.9, 1)).toEqual({ kind: 'ratio', ratio: 1 / 0.9 })
  })

  test('a jump back to 100% from further is the canvas reset (Cmd/Ctrl + 0)', () => {
    expect(stepOf(1.5, 1)).toEqual({ kind: 'reset' })
    expect(stepOf(0.5, 1)).toEqual({ kind: 'reset' })
  })

  test('no change, no step (past 500% or 25% the page zoom stops)', () => {
    expect(stepOf(5, 5)).toBeUndefined()
    expect(stepOf(0.25, 0.25)).toBeUndefined()
  })

  test('the wheel delta zooms the canvas by the ratio', () => {
    for (const ratio of [1.1, 0.8, 2]) {
      expect(Math.exp(-wheelDeltaFor(ratio) * 0.01)).toBeCloseTo(ratio, 10)
    }
  })
})
