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
  test('the places it works on: A2 right under A, not under the tall Home', () => {
    const places = gridPlaces(ITEMS, GAP, ROW_GAP)
    expect(places.get('a')).toEqual({ left: 1344, top: 0 })
    expect(places.get('b')).toEqual({ left: 2908, top: 0 })
    expect(places.get('a2')).toEqual({ left: 1344, top: 980 })
  })

  test('the left half of an artboard inserts before it, with a vertical bar in the gap', () => {
    const target = drop('b', 1500, 250)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['b'], before: 'a' }])
    expect(target?.indicator).toEqual({ kind: 'line', axis: 'y', x: 1312, y: 0, length: 500 })
    expect(after(target)).toEqual([['home@1', 'b@2', 'a@3'], ['a2@2']])
  })

  test('the right half inserts after it, the bar along its height', () => {
    const target = drop('home', 4000, 250)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['home'], after: 'b' }])
    expect(target?.indicator).toMatchObject({ kind: 'line', axis: 'y', x: 2908 + 1500 + 32 })
    expect(after(target)).toEqual([['a@1', 'b@2', 'home@3'], ['a2@2']])
    // Beside A2 (a lower row): the bar is at A2's height, not at a row band's.
    expect(drop('home', 2500, 1200)?.indicator).toEqual({
      kind: 'line',
      axis: 'y',
      x: 1344 + 1500 + 32,
      y: 980,
      length: 500,
    })
  })

  test('left or right of the grid: the row whose end is nearest the pointer', () => {
    expect(drop('home', 9000, 1200)?.moves).toEqual([
      { op: 'move', artboards: ['home'], after: 'a2' },
    ])
    expect(drop('home', 9000, 300)?.moves).toEqual([
      { op: 'move', artboards: ['home'], after: 'b' },
    ])
    expect(drop('b', -400, 3000)?.moves).toEqual([{ op: 'move', artboards: ['b'], before: 'home' }])
  })

  test('the gap right under a short artboard next to a tall one goes below it', () => {
    const target = drop('b', 2000, 600)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    // The bar is right under A (14 screen px at 50%), not under Home.
    expect(target?.indicator).toEqual({ kind: 'line', axis: 'x', x: 1344, y: 528, length: 1500 })
    // A2 had that place: a new row right under A's, so B sits between A and A2.
    expect(after(target)).toEqual([['home@1', 'a@2'], ['b@2'], ['a2@2']])
  })

  test('the bottom edge of an artboard goes below it, the top edge above it', () => {
    expect(drop('b', 2000, 1450)?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a2' }])
    // Over A2 is A: a new row between them.
    const over = drop('b', 2000, 1000)
    expect(over?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    expect(over?.indicator).toMatchObject({ kind: 'line', axis: 'x', y: 980 - 88 })
  })

  test('the gaps of a column: under the artboard above, or over the one below', () => {
    expect(drop('b', 2000, 650)?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    const over = drop('b', 2000, 900)
    expect(over?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a' }])
    expect(over?.indicator.y).toBe(980 - 88)
    // Under the last of a column, however far: below it (a new row at the bottom).
    const last = drop('b', 2000, 3000)
    expect(last?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'a2' }])
    expect(after(last)).toEqual([['home@1', 'a@2'], ['a2@2'], ['b@2']])
  })

  test('an empty cell is reached from the artboard over it: below Home, into row 2', () => {
    const target = drop('b', 600, 4900)
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['b'], below: 'home' }])
    expect(target?.indicator).toEqual({ kind: 'line', axis: 'x', x: 0, y: 4228, length: 1280 })
    expect(after(target)).toEqual([
      ['home@1', 'a@2'],
      ['b@1', 'a2@2'],
    ])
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
    // Y has nothing over it in its column: it starts with its row, under Home.
    expect(gridPlaces(items, GAP, ROW_GAP).get('y')).toEqual({ left: 1344, top: 1380 })
    const target = drop('home', 2000, 900 + ROW_GAP + 10, { items })
    expect(target?.moves).toEqual([{ op: 'move', artboards: ['home'], row: 1, column: 2 }])
    expect(after(target, items)).toEqual([['home@2'], ['x@1', 'y@2']])
  })

  test('nowhere new: over itself, or a place that keeps the layout', () => {
    expect(drop('a', 2000, 250)).toBeUndefined()
    // B is already right after A.
    expect(drop('b', 2500, 250)).toBeUndefined()
    // A2 is already below A.
    expect(drop('a2', 2000, 700)).toBeUndefined()
    // Under itself, the last of its column.
    expect(drop('a2', 2000, 2500)).toBeUndefined()
  })

  test('the edges follow the zoom (screen px), up to a quarter of the artboard', () => {
    // 40 screen px at 100% is 40 world px: 60 px under the top of A2 is its middle.
    expect(drop('b', 1500, 1040, { zoom: 1 })?.moves).toEqual([
      { op: 'move', artboards: ['b'], before: 'a2' },
    ])
    // At 5% the edge is a quarter of A2 (125 px).
    expect(drop('b', 1500, 1040, { zoom: 0.05 })?.moves).toEqual([
      { op: 'move', artboards: ['b'], below: 'a' },
    ])
  })

  test('the row names it makes are free', () => {
    const items: GridItem[] = [
      { id: 'a', width: 100, height: 100 },
      { id: 'b', row: 'Row 3', column: 2, width: 100, height: 100 },
    ]
    expect(drop('b', 50, -50, { items })?.moves).toEqual([
      { op: 'move', artboards: ['b'], row: 'Row 4', column: 1 },
      { op: 'moveRow', row: 'Row 4', to: 1 },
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
