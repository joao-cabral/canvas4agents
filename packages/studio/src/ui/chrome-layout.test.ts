import { describe, expect, test } from 'vitest'
import {
  CHROME_GAP,
  CHROME_MARGIN,
  CHROME_MORE_BELOW,
  CHROME_TINY_BELOW,
  CHROME_TWO_ROWS_BELOW,
  chromeLayout,
  switcherRoom,
} from './chrome-layout.js'

// In a chat's side panel the Studio is a few hundred px wide: its pills must never overlap or
// leave the frame, so the less used actions go into "⋯" and the switchers may take a row of their
// own.
describe('chromeLayout', () => {
  test('a wide Studio keeps every action in its bar, on one row', () => {
    for (const width of [CHROME_MORE_BELOW, 640, 900, 1440]) {
      expect(chromeLayout(width)).toEqual({ more: [], rows: 1, tiny: false })
    }
  })

  test('an unknown width (not measured yet) keeps the full layout', () => {
    expect(chromeLayout(0)).toEqual({ more: [], rows: 1, tiny: false })
    expect(chromeLayout(Number.NaN)).toEqual({ more: [], rows: 1, tiny: false })
  })

  test('below the first breakpoint Preview, Settings, Export and the agent go into "⋯"', () => {
    expect(chromeLayout(CHROME_MORE_BELOW - 1)).toEqual({
      more: ['play', 'settings', 'export', 'agent'],
      rows: 1,
      tiny: false,
    })
    expect(chromeLayout(CHROME_TWO_ROWS_BELOW).rows).toBe(1)
  })

  test('below the second the switchers get a row of their own', () => {
    for (const width of [CHROME_TWO_ROWS_BELOW - 1, 380, 320, CHROME_TINY_BELOW]) {
      const layout = chromeLayout(width)
      expect(layout.rows).toBe(2)
      expect(layout.tiny).toBe(false)
      expect(layout.more).toEqual(['play', 'settings', 'export', 'agent'])
    }
  })

  test('below the third (a side panel by a wide chat, down to 200) the view toggle goes too', () => {
    for (const width of [CHROME_TINY_BELOW - 1, 280, 240, 200]) {
      expect(chromeLayout(width)).toEqual({
        more: ['view', 'play', 'settings', 'export', 'agent'],
        rows: 2,
        tiny: true,
      })
    }
  })
})

describe('switcherRoom', () => {
  test('on one row the switchers stop short of the pills on their right', () => {
    const layout = chromeLayout(520)
    expect(switcherRoom(520, layout, 300)).toBe(300 - CHROME_MARGIN - CHROME_GAP)
  })

  test('never wider than the Studio less its margins', () => {
    const layout = chromeLayout(900)
    expect(switcherRoom(900, layout, 2000)).toBe(900 - 2 * CHROME_MARGIN)
    expect(switcherRoom(900, layout)).toBe(900 - 2 * CHROME_MARGIN)
  })

  test('on a row of their own they take the whole width', () => {
    const layout = chromeLayout(380)
    expect(switcherRoom(380, layout, 180)).toBe(380 - 2 * CHROME_MARGIN)
  })

  test('never negative', () => {
    expect(switcherRoom(10, chromeLayout(10), 5)).toBe(0)
    expect(switcherRoom(520, chromeLayout(520), 4)).toBe(0)
  })
})
