import { expect, test } from 'vitest'
import { stillSize } from './draw-still.js'

// The still lies under and over the live page: at another size than it says, the page jumps.
test('a still covers the page at its proportions, and says how much when it is cut', () => {
  const size = { width: 1250, maxHeight: 16_000 }
  expect(stillSize({ width: 1280, height: 5000 }, size, true)).toEqual({
    width: 1250,
    height: 4883,
    pageHeight: 5000,
  })
  // A small one is never wider than the page; a sharp one is, on a screen with more pixels.
  expect(stillSize({ width: 390, height: 800 }, { width: 400, maxHeight: 3000 }, false).width).toBe(
    390,
  )
  expect(stillSize({ width: 390, height: 800 }, { width: 640, maxHeight: 3000 }, true).width).toBe(
    640,
  )
  // Too tall: half the width at most, then cut.
  expect(
    stillSize({ width: 1000, height: 20_000 }, { width: 400, maxHeight: 3000 }, false),
  ).toEqual({
    width: 200,
    height: 3000,
    pageHeight: 15_000,
  })
})
