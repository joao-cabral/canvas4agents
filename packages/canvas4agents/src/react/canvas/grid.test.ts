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

  it('stacks each column: an artboard sits right under the one above it in its column', () => {
    const places = gridPlaces(
      [
        { id: 'cover', width: 390, height: 800 },
        { id: 'a', width: 1280, height: 2000 },
        { id: 'below-cover', row: 'Row 2', width: 390, height: 700 },
        { id: 'a2', row: 'Row 2', column: 2, width: 390, height: 700 },
      ],
      64,
      240,
    )
    // Under the short cover, not under the tall A next to it.
    expect(places.get('below-cover')).toEqual({ left: 0, top: 1040 })
    // A2 sits right under A: same left, under A.
    expect(places.get('a2')).toEqual({ left: places.get('a')?.left, top: 2240 })
    expect(places.get('a')).toEqual({ left: 454, top: 0 })
  })

  it('starts a column that is empty above under the row before (its shortest artboard)', () => {
    const places = gridPlaces(
      [
        { id: 'tall', width: 1000, height: 4000 },
        { id: 'short', width: 1000, height: 500 },
        { id: 'x', row: 'Two', column: 3, width: 1000, height: 600 },
        { id: 'y', row: 'Three', column: 3, width: 1000, height: 600 },
      ],
      64,
      480,
    )
    expect(places.get('x')).toEqual({ left: 2128, top: 980 })
    // Under x, its column's last one.
    expect(places.get('y')).toEqual({ left: 2128, top: 2060 })
  })

  it('skips an empty cell: the next one in the column sits under the last one above', () => {
    const places = gridPlaces(
      [
        { id: 'a', width: 100, height: 100 },
        { id: 'b', width: 100, height: 1000 },
        { id: 'c', row: 'Two', column: 2, width: 100, height: 100 },
        { id: 'd', row: 'Three', width: 100, height: 100 },
      ],
      10,
      50,
    )
    expect(places.get('c')).toEqual({ left: 110, top: 1050 })
    // Row 3's floor is under row 2 (c), so d does not climb up next to b.
    expect(places.get('d')).toEqual({ left: 0, top: 1200 })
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
