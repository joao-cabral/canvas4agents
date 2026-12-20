import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { placePopover } from './popover.js'

// A popover must fit the frame it is in, even a narrow, short one (a chat's side panel): it flips
// to the side with room, slides back inside, and scrolls when neither side has room.
const rect = (left: number, top: number, width: number, height: number) =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
  }) as DOMRect

let size: { width: number; height: number }
beforeEach(() => {
  size = { width: window.innerWidth, height: window.innerHeight }
  Object.assign(window, { innerWidth: 380, innerHeight: 600 })
})
afterEach(() => {
  Object.assign(window, { innerWidth: size.width, innerHeight: size.height })
})

describe('placePopover', () => {
  test('below its trigger when there is room', () => {
    const style = placePopover(rect(20, 20, 32, 32), rect(0, 0, 200, 300), 'bottom', 'start')
    expect(style).toMatchObject({ top: 58, left: 20, maxHeight: 600 - 8 - 58, overflowY: 'auto' })
  })

  test('flips above a trigger near the bottom', () => {
    const style = placePopover(rect(20, 540, 32, 32), rect(0, 0, 200, 300), 'bottom', 'start')
    expect(style.top).toBe(540 - 6 - 300)
  })

  test('slides back inside the right edge', () => {
    const style = placePopover(rect(340, 20, 32, 32), rect(0, 0, 220, 100), 'bottom', 'start')
    expect(style.left).toBe(380 - 8 - 220)
  })

  test('never past the left edge, even wider than the frame', () => {
    const style = placePopover(rect(10, 20, 32, 32), rect(0, 0, 500, 100), 'bottom', 'end')
    expect(style.left).toBe(8)
  })

  test('fits neither side: the side with more room, capped there, and scrolls', () => {
    const style = placePopover(rect(20, 300, 32, 32), rect(0, 0, 200, 584), 'bottom', 'start')
    expect(style).toMatchObject({ top: 8, maxHeight: 300 - 6 - 8, overflowY: 'auto' })
  })

  test('a menu taller than the panel under a trigger at the top ends at the bottom margin', () => {
    // The Studio's "⋯" in a chat's side panel: the whole menu is 1200 px tall.
    const style = placePopover(rect(200, 20, 32, 32), rect(0, 0, 220, 1200), 'bottom', 'end')
    expect(style.top).toBe(58)
    expect(style.maxHeight).toBe(600 - 8 - 58)
    expect((style.top as number) + (style.maxHeight as number)).toBe(600 - 8)
  })

  test('a short frame with little room on either side: the whole height', () => {
    Object.assign(window, { innerHeight: 200 })
    const style = placePopover(rect(20, 20, 32, 32), rect(0, 0, 200, 600), 'bottom', 'start')
    expect(style).toMatchObject({ top: 8, maxHeight: 184 })
  })
})
