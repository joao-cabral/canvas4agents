import { describe, expect, test } from 'vitest'
import { MIN_RESIZE, resizedSize, snapResize } from './resize.js'

const start = { width: 200, height: 100 }

// The delta comes in screen px and the element changes in page px: with the canvas at 25%, 10
// screen px are 40 page px. Getting the side or the zoom wrong makes the handle move backwards or
// 4× too far.
describe('resizedSize', () => {
  test.each([
    {
      name: 'bottom-right corner at 100%',
      handle: { x: 1, y: 1 },
      dx: 30,
      dy: 20,
      scale: 1,
      keepRatio: false,
      size: { width: 230, height: 120 },
    },
    {
      name: 'zoom 25%: screen delta × 4',
      handle: { x: 1, y: 1 },
      dx: 10,
      dy: 5,
      scale: 0.25,
      keepRatio: false,
      size: { width: 240, height: 120 },
    },
    {
      name: 'top-left corner grows when pulled outwards',
      handle: { x: -1, y: -1 },
      dx: -20,
      dy: -10,
      scale: 1,
      keepRatio: false,
      size: { width: 220, height: 110 },
    },
    {
      name: 'side handle only changes the width',
      handle: { x: 1, y: 0 },
      dx: 50,
      dy: 80,
      scale: 1,
      keepRatio: false,
      size: { width: 250, height: 100 },
    },
    {
      name: 'ratio follows the axis that changed most',
      handle: { x: 1, y: 1 },
      dx: 100,
      dy: 10,
      scale: 1,
      keepRatio: true,
      size: { width: 300, height: 150 },
    },
    {
      name: 'ratio from a side handle carries the width along',
      handle: { x: 0, y: 1 },
      dx: 0,
      dy: 50,
      scale: 1,
      keepRatio: true,
      size: { width: 300, height: 150 },
    },
    {
      name: 'the minimum holds both sides',
      handle: { x: 1, y: 1 },
      dx: -500,
      dy: -500,
      scale: 1,
      keepRatio: false,
      size: { width: MIN_RESIZE, height: MIN_RESIZE },
    },
  ] as const)('$name', ({ handle, dx, dy, scale, keepRatio, size }) => {
    expect(resizedSize({ start, handle, dx, dy, scale, keepRatio })).toEqual(size)
  })
})

describe('snapResize', () => {
  const measure = {
    parent: { rect: { x: 0, y: 0, width: 600, height: 400 }, display: 'block' },
    siblings: [{ x: 0, y: 120, width: 320, height: 80 }],
    natural: null,
  }

  test('near the parent width becomes 100%, with guides on its edges', () => {
    const snap = snapResize({
      size: { width: 596, height: 100 },
      start,
      handle: { x: 1, y: 0 },
      keepRatio: false,
      measure,
      threshold: 6,
    })
    expect(snap.fillsParent).toBe(true)
    expect(snap.size.width).toBe(600)
    expect(snap.guides.map((guide) => guide.x)).toEqual([0, 600])
  })

  test('width equal to a sibling carries the height along with a fixed ratio', () => {
    const snap = snapResize({
      size: { width: 317, height: 158 },
      start,
      handle: { x: 1, y: 1 },
      keepRatio: true,
      measure,
      threshold: 6,
    })
    expect(snap.fillsParent).toBe(false)
    expect(snap.size).toEqual({ width: 320, height: 160 })
  })

  test('far from everything stays as it is', () => {
    const size = { width: 450, height: 130 }
    expect(
      snapResize({ size, start, handle: { x: 1, y: 1 }, keepRatio: false, measure, threshold: 6 }),
    ).toEqual({ size, fillsParent: false, guides: [] })
  })
})
