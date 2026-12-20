import { describe, expect, it } from 'vitest'
import { gridPlaces } from './grid.js'

describe('gridPlaces', () => {
  it('keeps one row as the old strip', () => {
    const places = gridPlaces(
      [
        { id: 'a', width: 1280, height: 900 },
        { id: 'b', width: 390, height: 800 },
      ],
      64,
      240,
    )
    expect(places.get('a')).toEqual({ left: 0, top: 0 })
    expect(places.get('b')).toEqual({ left: 1344, top: 0 })
  })

  it('stacks rows under the tallest artboard of the row above and lines up columns', () => {
    const places = gridPlaces(
      [
        { id: 'cover', width: 390, height: 800 },
        { id: 'a', width: 1280, height: 2000 },
        { id: 'a2', row: 'Row 2', column: 2, width: 390, height: 700 },
      ],
      64,
      240,
    )
    // A2 sits right under A: same left, below the tallest of row 1.
    expect(places.get('a2')).toEqual({ left: places.get('a')?.left, top: 2240 })
    expect(places.get('a')).toEqual({ left: 454, top: 0 })
  })

  it('makes each column as wide as its widest artboard', () => {
    const places = gridPlaces(
      [
        { id: 'phone', width: 390, height: 800 },
        { id: 'next', width: 390, height: 800 },
        { id: 'desktop', row: 'Desktop', width: 1280, height: 900 },
        { id: 'tablet', row: 'Desktop', width: 768, height: 900 },
      ],
      64,
      240,
    )
    expect(places.get('next')?.left).toBe(1344)
    expect(places.get('tablet')?.left).toBe(1344)
  })
})
