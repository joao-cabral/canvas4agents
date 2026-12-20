import { describe, expect, test } from 'vitest'
import { arrange, layoutRows, layoutVersion, restoreMoves } from '../../agent/arrange.js'
import { type DropInput, dropTarget } from './drop-target.js'
import { type GridItem, gridPlaces } from './grid.js'

const GAP = 64
const ROW_GAP = 480

// Home is a tall page; the covers A and B sit next to it, A2 right under A.
const ITEMS: GridItem[] = [
  { id: 'home', width: 1280, height: 4200 },
  { id: 'a', width: 1500, height: 500 },
  { id: 'b', width: 1500, height: 500 },
  { id: 'a2', row: 'Row 2', column: 2, width: 1500, height: 500 },
]

const drop = (dragged: string, x: number, y: number, extra: Partial<DropInput> = {}) => {
  const items = extra.items ?? ITEMS
  return dropTarget({
    items,
    places: gridPlaces(items, GAP, ROW_GAP),
    dragged,
    point: { x, y },
    gap: GAP,
    rowGap: ROW_GAP,
    zoom: 0.5,
    ...extra,
  })
}

/** The rows after the drop, as ids. */
const after = (target: ReturnType<typeof dropTarget>, items: readonly GridItem[] = ITEMS) =>
  layoutRows(arrange(items, target?.moves ?? [])).map((row) =>
    row.cells.map((cell) => `${cell.item.id}@${cell.column}`),
  )

describe('dropTarget', () => {
  test('the places it works on', () => {
    const places = gridPlaces(ITEMS, GAP, ROW_GAP)
    expect(places.get('a')).toEqual({ left: 1344, top: 0 })
    expect(places.get('b')).toEqual({ left: 2908, top: 0 })
    expect(places.get('a2')).toEqual({ left: 1344, top: 4680 })
  })

  test('the left half of an artboard inserts before it, with a vertical bar in the gap', () => {
    const target = drop('b', 1500, 250)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['b'], before: 'a' }])
    expect(target?.indicator).toEqual({ kind: 'line', axis: 'y', x: 1312, y: 0, length: 500 })
    expect(after(target)).toEqual([['home@1', 'b@2', 'a@3'], ['a2@2']])
  })

  test('the right half inserts after it', () => {
    const target = drop('home', 4000, 250)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['home'], after: 'b' }])
    expect(target?.indicator).toMatchObject({ kind: 'line', axis: 'y', x: 2908 + 1500 + 32 })
    expect(after(target)).toEqual([['a@1', 'b@2', 'home@3'], ['a2@2']])
  })

  test('past the last column of a row: after its last artboard', () => {
    expect(drop('home', 9000, 4900)?.moves).toEqual([
      { op: 'move', artboards: ['home'], after: 'a2' },
    ])
  })

  test('the free space under a short artboard of a tall row goes below it: a new row there', () => {
    const target = drop('b', 2000, 2000)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    expect(target?.indicator).toMatchObject({ kind: 'line', axis: 'x', x: 1344, length: 1500 })
    expect(after(target)).toEqual([['home@1', 'a@2'], ['b@2'], ['a2@2']])
  })

  test('the bottom edge of an artboard goes below it, the top edge above it', () => {
    expect(drop('b', 2000, 5150)?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a2' }])
    // Over A2 is A: a new row between them.
    const over = drop('b', 2000, 4700)
    expect(over?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    expect(over?.indicator).toMatchObject({ kind: 'line', axis: 'x', y: 4680 - 88 })
  })

  test('above an artboard of the first row: a new row at the top', () => {
    const target = drop('a2', 2000, 10)
    expect(target?.moves).toEqual([
      { op: 'move', artboards: ['a2'], row: 'Row 3', column: 2 },
      { op: 'moveRow', row: 'Row 3', to: 1 },
    ])
    expect(after(target)).toEqual([['a2@2'], ['home@1', 'a@2', 'b@3']])
  })

  test('above an artboard whose place above is free: into that row', () => {
    const items: GridItem[] = [
      { id: 'home', width: 1280, height: 900 },
      { id: 'x', row: 'Two', width: 1280, height: 900 },
      { id: 'y', row: 'Two', width: 1500, height: 500 },
    ]
    const target = drop('home', 2000, 900 + ROW_GAP + 10, { items })
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['home'], row: 1, column: 2 }])
    expect(after(target, items)).toEqual([['home@2'], ['x@1', 'y@2']])
  })

  test('an empty cell of a row: a box, into that row and column', () => {
    const target = drop('b', 600, 4900)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['b'], row: 2, column: 1 }])
    expect(target?.indicator).toEqual({ kind: 'box', x: 0, y: 4680, width: 1280, height: 500 })
    expect(after(target)).toEqual([
      ['home@1', 'a@2'],
      ['b@1', 'a2@2'],
    ])
  })

  test('the gap between rows: under the artboard above, or over the one below', () => {
    expect(drop('b', 2000, 4250)?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    expect(drop('b', 2000, 4600)?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    // Column 1 under Home: nothing below it in row 2, so under Home (row 2 has room there).
    expect(drop('b', 600, 4300)?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'home' }])
  })

  test('under the last row where nothing is above: a new row at the bottom', () => {
    const target = drop('b', 600, 6000)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['b'], row: 'Row 3', column: 1 }])
    expect(target?.indicator).toEqual({
      kind: 'box',
      x: 0,
      y: 5180 + ROW_GAP,
      width: 1500,
      height: 500,
    })
  })

  test('nowhere new: over itself, or a place that keeps the layout', () => {
    expect(drop('a', 2000, 250)).toBeUndefined()
    // B is already right after A.
    expect(drop('b', 2500, 250)).toBeUndefined()
    // A2 is already below A.
    expect(drop('a2', 2000, 2000)).toBeUndefined()
  })

  test('the edges follow the zoom (screen px), up to a quarter of the artboard', () => {
    // 40 screen px at 100% is 40 world px: 60 px under the top of A2 is its middle.
    expect(drop('b', 1500, 4740, { zoom: 1 })?.moves).toEqual([
      { op: 'move', artboards: ['b'], before: 'a2' },
    ])
    // At 5% the edge is a quarter of A2 (125 px).
    expect(drop('b', 1500, 4740, { zoom: 0.05 })?.moves).toEqual([
      { op: 'move', artboards: ['b'], below: 'a' },
    ])
  })

  test('the row names it makes are free', () => {
    const items: GridItem[] = [
      { id: 'a', width: 100, height: 100 },
      { id: 'b', row: 'Row 3', column: 2, width: 100, height: 100 },
    ]
    expect(drop('a', 50, 2000, { items })?.moves).toEqual([
      { op: 'move', artboards: ['a'], row: 'Row 4', column: 1 },
    ])
  })
})

describe('dropTarget and restoreMoves', () => {
  test('every drop on the grid can be undone', () => {
    let drops = 0
    for (const dragged of ITEMS.map((item) => item.id)) {
      for (let x = -200; x < 4600; x += 150) {
        for (let y = -300; y < 6400; y += 170) {
          const target = drop(dragged, x, y)
          if (!target) continue
          const moved = arrange(ITEMS, target.moves)
          const undo = restoreMoves(moved, ITEMS) ?? []
          drops++
          expect(layoutVersion(arrange(moved, undo))).toBe(layoutVersion(ITEMS))
        }
      }
    }
    expect(drops).toBeGreaterThan(100)
  })
})
