import { describe, expect, test } from 'vitest'
import { mostlyVisible, panToReveal } from './reveal.js'

// Sending a comment or a note opens its thread and the agent's cursor moves: the canvas must not
// jump to center what the person is already looking at, and when it must move, by the least.

const area = { left: 0, top: 0, right: 1000, bottom: 600 }

describe('panToReveal', () => {
  test('stays put when the target is fully visible', () => {
    expect(panToReveal({ x: 100, y: 100, width: 200, height: 80 }, area)).toBeUndefined()
  })

  test('stays put when the target is mostly visible (a bit past an edge)', () => {
    // 75% of it on screen.
    expect(panToReveal({ x: 700, y: 100, width: 400, height: 100 }, area)).toBeUndefined()
    expect(mostlyVisible({ x: 700, y: 100, width: 400, height: 100 }, area)).toBe(true)
  })

  test('stays put for a section taller than the view that fills it', () => {
    // A hero 2000px tall, its middle on screen: it covers the whole view.
    expect(panToReveal({ x: 0, y: -500, width: 1000, height: 2000 }, area)).toBeUndefined()
  })

  test('moves by the least when the target is mostly off-screen', () => {
    // 20% visible at the right edge: it moves just enough to bring the right edge in.
    expect(panToReveal({ x: 920, y: 100, width: 400, height: 100 }, area)).toEqual({
      x: 320,
      y: 0,
    })
  })

  test('brings a target from far away to the nearest edge, not to the center', () => {
    expect(panToReveal({ x: 3000, y: 900, width: 100, height: 50 }, area)).toEqual({
      x: 2100,
      y: 350,
    })
    expect(panToReveal({ x: -500, y: -300, width: 100, height: 50 }, area)).toEqual({
      x: -500,
      y: -300,
    })
  })

  test('shows the start of a target bigger than the view when it is off-screen', () => {
    // Another artboard, below: its top comes to the top of the view.
    expect(panToReveal({ x: 100, y: 1500, width: 600, height: 2000 }, area)).toEqual({
      x: 0,
      y: 1500,
    })
  })

  test('keeps the insets (bars over the canvas) out of the visible area', () => {
    const inset = { left: 24, top: 56, right: 976, bottom: 504 }
    // Hidden under the top bar.
    expect(panToReveal({ x: 100, y: 0, width: 200, height: 40 }, inset)).toEqual({
      x: 0,
      y: -56,
    })
  })

  test('a point moves only when it is outside', () => {
    expect(panToReveal({ x: 500, y: 300, width: 0, height: 0 }, area)).toBeUndefined()
    expect(panToReveal({ x: 1200, y: 300, width: 0, height: 0 }, area)).toEqual({ x: 200, y: 0 })
  })
})
