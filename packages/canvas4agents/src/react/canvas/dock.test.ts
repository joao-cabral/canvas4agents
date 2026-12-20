import { describe, expect, test } from 'vitest'
import { DOCK_MARGIN, dockCompact } from './dock.js'

// The tool dock folds its insert tools into one menu only when it would not fit the canvas.
describe('dockCompact', () => {
  test('a dock that fits with its margins stays full', () => {
    expect(dockCompact(900, 365)).toBe(false)
    expect(dockCompact(365 + 2 * DOCK_MARGIN, 365)).toBe(false)
  })

  test('a dock wider than the canvas less its margins folds', () => {
    expect(dockCompact(365 + 2 * DOCK_MARGIN - 1, 365)).toBe(true)
    expect(dockCompact(320, 365)).toBe(true)
  })

  test('unknown sizes keep the full dock', () => {
    expect(dockCompact(0, 365)).toBe(false)
    expect(dockCompact(320, 0)).toBe(false)
  })
})
