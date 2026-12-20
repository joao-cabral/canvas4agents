import { describe, expect, test } from 'vitest'
import { DOCK_MARGIN, dockLevel } from './dock.js'

// The tool dock folds only as far as it must to fit the canvas with a margin on each side, down to
// a chat's side panel about 200 px wide.
const widths = { full: 365, compact: 273 }

describe('dockLevel', () => {
  test('a dock that fits with its margins stays full', () => {
    expect(dockLevel(900, widths)).toBe('full')
    expect(dockLevel(365 + 2 * DOCK_MARGIN, widths)).toBe('full')
  })

  test('one px short, the insert tools fold', () => {
    expect(dockLevel(365 + 2 * DOCK_MARGIN - 1, widths)).toBe('compact')
    expect(dockLevel(273 + 2 * DOCK_MARGIN, widths)).toBe('compact')
  })

  test('narrower than the compact dock, the hand and the pen fold too', () => {
    for (const width of [273 + 2 * DOCK_MARGIN - 1, 280, 240, 200]) {
      expect(dockLevel(width, widths)).toBe('tiny')
    }
  })

  test('a level not measured yet is tried first', () => {
    expect(dockLevel(240, {})).toBe('full')
    expect(dockLevel(240, { full: 365 })).toBe('compact')
  })

  test('an unknown canvas width keeps the full dock', () => {
    expect(dockLevel(0, widths)).toBe('full')
  })
})
