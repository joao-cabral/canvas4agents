import { describe, expect, test } from 'vitest'
import {
  artboardPromptTarget,
  PROMPT_ARTBOARD_TOP,
  PROMPT_GAP,
  promptPlacement,
} from './prompt-placement.js'

const bounds = { left: 12, top: 56, right: 1000, bottom: 800 }
const size = { width: 380, height: 100 }

describe('promptPlacement', () => {
  test('goes below the target, aligned with its left edge', () => {
    const target = { left: 200, top: 100, right: 500, bottom: 300 }
    expect(promptPlacement({ target, size, bounds })).toEqual({
      left: 200,
      top: 300 + PROMPT_GAP,
      width: 380,
      side: 'below',
    })
  })

  test('stays clear of the selection bubble under the element', () => {
    const target = { left: 200, top: 100, right: 500, bottom: 300 }
    const bubble = { left: 200, top: 310, right: 420, bottom: 350 }
    // A box far to the side does not push it.
    const aside = { left: 700, top: 300, right: 800, bottom: 600 }
    expect(promptPlacement({ target, avoid: [bubble, aside], size, bounds }).top).toBe(
      350 + PROMPT_GAP,
    )
  })

  test('goes above when there is no room below', () => {
    const target = { left: 200, top: 500, right: 500, bottom: 760 }
    expect(promptPlacement({ target, size, bounds })).toMatchObject({
      top: 500 - PROMPT_GAP - 100,
      side: 'above',
    })
  })

  test('with room on neither side, it takes the roomier one inside the bounds', () => {
    const target = { left: 200, top: 60, right: 500, bottom: 700 }
    expect(promptPlacement({ target, size, bounds })).toEqual({
      left: 200,
      top: 700,
      width: 380,
      side: 'over',
    })
    // A target scrolled out above the canvas: the field sits at the top of it.
    const gone = { left: 200, top: -900, right: 500, bottom: -300 }
    expect(promptPlacement({ target: gone, size, bounds })).toMatchObject({ top: 56, side: 'over' })
  })

  test('stays inside the canvas and never gets wider than it', () => {
    const target = { left: 900, top: 100, right: 1200, bottom: 200 }
    expect(promptPlacement({ target, size, bounds }).left).toBe(1000 - 380)
    const narrow = { left: 12, top: 56, right: 368, bottom: 800 }
    expect(promptPlacement({ target, size, bounds: narrow })).toMatchObject({
      left: 12,
      width: 356,
    })
    const offLeft = { left: -300, top: 100, right: 100, bottom: 200 }
    expect(promptPlacement({ target: offLeft, size, bounds }).left).toBe(12)
  })
})

describe('artboardPromptTarget', () => {
  test('a short artboard is all of it, with its header', () => {
    const frame = { left: 100, top: 100, right: 600, bottom: 220 }
    expect(artboardPromptTarget(frame, bounds, 30)).toEqual({
      left: 100,
      right: 600,
      top: 70,
      bottom: 220,
    })
  })

  test('a tall one is its visible top', () => {
    const frame = { left: 100, top: 100, right: 600, bottom: 3000 }
    expect(artboardPromptTarget(frame, bounds, 30).bottom).toBe(100 + PROMPT_ARTBOARD_TOP)
    const scrolled = { left: 100, top: -500, right: 600, bottom: 3000 }
    expect(artboardPromptTarget(scrolled, bounds, 30).bottom).toBe(56 + PROMPT_ARTBOARD_TOP)
  })

  test('below a tall artboard, the field opens under its top', () => {
    const frame = { left: 100, top: 100, right: 600, bottom: 3000 }
    const place = promptPlacement({
      target: artboardPromptTarget(frame, bounds, 30),
      size,
      bounds,
    })
    expect(place).toMatchObject({ top: 100 + PROMPT_ARTBOARD_TOP + PROMPT_GAP, side: 'below' })
  })
})
