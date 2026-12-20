import { describe, expect, test } from 'vitest'
import {
  CHROME_GAP,
  CHROME_MARGIN,
  CHROME_MORE_BELOW,
  CHROME_ONE_PILL_BELOW,
  chromeLayout,
  switcherRoom,
} from './chrome-layout.js'

// In a chat's side panel the Studio is a few hundred px wide, down to about 200: its pills must
// never overlap or leave the frame. The less used actions go into "⋯" first; narrower, the top is
// one pill (the switchers and "⋯") and "⋯" holds everything else.
const NARROW = ['play', 'settings', 'export', 'agent']
const ALL = ['history', 'zoom', 'view', ...NARROW]

describe('chromeLayout', () => {
  test('a wide Studio keeps every action in its bars', () => {
    for (const width of [CHROME_MORE_BELOW, 640, 900, 1440]) {
      expect(chromeLayout(width)).toEqual({ more: [], onePill: false })
    }
  })

  test('an unknown width (not measured yet) keeps the full layout', () => {
    expect(chromeLayout(0)).toEqual({ more: [], onePill: false })
    expect(chromeLayout(Number.NaN)).toEqual({ more: [], onePill: false })
  })

  test('below the first breakpoint Preview, Settings, Export and the agent go into "⋯"', () => {
    for (const width of [CHROME_MORE_BELOW - 1, 520, CHROME_ONE_PILL_BELOW]) {
      expect(chromeLayout(width)).toEqual({ more: NARROW, onePill: false })
    }
  })

  test('below the second the top is one pill, and "⋯" holds history, zoom and view too', () => {
    for (const width of [CHROME_ONE_PILL_BELOW - 1, 380, 320, 240, 200]) {
      expect(chromeLayout(width)).toEqual({ more: ALL, onePill: true })
    }
  })
})

describe('switcherRoom', () => {
  test('next to other pills the switchers stop short of them', () => {
    const layout = chromeLayout(520)
    expect(switcherRoom(520, layout, 300)).toBe(300 - CHROME_MARGIN - CHROME_GAP)
  })

  test('never wider than the Studio less its margins', () => {
    const layout = chromeLayout(900)
    expect(switcherRoom(900, layout, 2000)).toBe(900 - 2 * CHROME_MARGIN)
    expect(switcherRoom(900, layout)).toBe(900 - 2 * CHROME_MARGIN)
  })

  test('as the only pill it takes the whole width', () => {
    const layout = chromeLayout(240)
    expect(switcherRoom(240, layout, 120)).toBe(240 - 2 * CHROME_MARGIN)
  })

  test('never negative', () => {
    expect(switcherRoom(10, chromeLayout(10))).toBe(0)
    expect(switcherRoom(520, chromeLayout(520), 4)).toBe(0)
  })
})
