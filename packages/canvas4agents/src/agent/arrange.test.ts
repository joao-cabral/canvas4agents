import { describe, expect, it } from 'vitest'
import {
  ArrangeError,
  type ArrangeMove,
  arrange,
  type LayoutItem,
  layoutRows,
  layoutVersion,
  restoreMoves,
} from './arrange.js'

/** The layout as `row: id@column …` lines, to compare at a glance. */
const grid = (items: readonly LayoutItem[]) =>
  layoutRows(items).map(
    (row) =>
      `${row.name ?? '-'}: ${row.cells.map((cell) => `${cell.item.id}@${cell.column}`).join(' ')}`,
  )

const strip = (...ids: string[]): LayoutItem[] => ids.map((id) => ({ id }))

describe('layoutRows', () => {
  it('shows a list without rows as one row, side by side', () => {
    expect(grid(strip('a', 'b', 'c'))).toEqual(['-: a@1 b@2 c@3'])
  })

  it('orders rows by their first artboard and anchors columns', () => {
    const items: LayoutItem[] = [
      { id: 'a' },
      { id: 'x', row: 'Second', column: 3 },
      { id: 'b' },
      { id: 'y', row: 'second' },
      { id: 'z', row: 'Second', column: 2 },
    ]
    // Same row in any case; an anchor never goes left of the previous artboard.
    expect(grid(items)).toEqual(['-: a@1 b@2', 'Second: x@3 y@4 z@5'])
  })
})

describe('arrange', () => {
  const owner = () => strip('cover', 'a', 'b')

  it('puts an artboard below another, in its column, in a new row (the owner case)', () => {
    const items = [...owner(), { id: 'a2' }]
    const next = arrange(items, [{ op: 'move', artboards: ['a2'], below: 'a' }])
    expect(grid(next)).toEqual(['-: cover@1 a@2 b@3', 'Row 2: a2@2'])
    // The input is not changed.
    expect(grid(items)).toEqual(['-: cover@1 a@2 b@3 a2@4'])
  })

  it('fills the row below when the place is free, and opens a row when it is taken', () => {
    let items = [...owner(), { id: 'a2' }, { id: 'b2' }, { id: 'a3' }]
    items = arrange(items, [
      { op: 'move', artboards: ['a2'], below: 'a' },
      { op: 'move', artboards: ['b2'], below: 'b' },
    ])
    expect(grid(items)).toEqual(['-: cover@1 a@2 b@3 a3@4', 'Row 2: a2@2 b2@3'])
    // Below a again: a2 is there, so a new row right under a's row.
    expect(grid(arrange(items, [{ op: 'move', artboards: ['a3'], below: 'a' }]))).toEqual([
      '-: cover@1 a@2 b@3',
      'Row 3: a3@2',
      'Row 2: a2@2 b2@3',
    ])
    // Below a2: the next row down.
    expect(grid(arrange(items, [{ op: 'move', artboards: ['a3'], below: 'a2' }]))).toEqual([
      '-: cover@1 a@2 b@3',
      'Row 2: a2@2 b2@3',
      'Row 3: a3@2',
    ])
  })

  it('keeps an anchored artboard in its column when the one before it leaves', () => {
    let items = arrange(
      [...owner(), { id: 'a2' }, { id: 'x' }],
      [
        { op: 'move', artboards: ['a2'], below: 'a' },
        { op: 'move', artboards: ['x'], before: 'a2' },
      ],
    )
    expect(grid(items)).toEqual(['-: cover@1 a@2 b@3', 'Row 2: x@2 a2@3'])
    items = arrange(items, [{ op: 'move', artboards: ['x'], row: 1 }])
    expect(grid(items)).toEqual(['-: cover@1 a@2 b@3 x@4', 'Row 2: a2@2'])
  })

  it('moves several artboards before or after another, in its row', () => {
    const items = strip('a', 'b', 'c', 'd')
    expect(grid(arrange(items, [{ op: 'move', artboards: ['d', 'c'], before: 'a' }]))).toEqual([
      '-: d@1 c@2 a@3 b@4',
    ])
    expect(grid(arrange(items, [{ op: 'move', artboards: ['a'], after: 'c' }]))).toEqual([
      '-: b@1 c@2 a@3 d@4',
    ])
  })

  it('moves into a row by name or number, at its end or at a column; a new name makes a row', () => {
    const items = strip('a', 'b', 'c', 'd')
    const two = arrange(items, [{ op: 'move', artboards: ['c', 'd'], row: 'Mobile' }])
    expect(grid(two)).toEqual(['-: a@1 b@2', 'Mobile: c@1 d@2'])
    expect(
      grid(arrange(two, [{ op: 'move', artboards: ['b'], row: 'mobile', column: 2 }])),
    ).toEqual(['-: a@1', 'Mobile: c@1 b@2 d@3'])
    expect(grid(arrange(two, [{ op: 'move', artboards: ['a'], row: '2', column: 4 }]))).toEqual([
      '-: b@1',
      'Mobile: c@1 d@2 a@4',
    ])
    // A row left empty goes away.
    expect(grid(arrange(two, [{ op: 'move', artboards: ['c', 'd'], row: 1 }]))).toEqual([
      '-: a@1 b@2 c@3 d@4',
    ])
  })

  it('moves and renames whole rows', () => {
    const items = arrange(strip('a', 'b', 'c'), [
      { op: 'move', artboards: ['b'], row: 'B' },
      { op: 'move', artboards: ['c'], row: 'C' },
    ])
    expect(grid(arrange(items, [{ op: 'moveRow', row: 'C', before: 1 }]))).toEqual([
      'C: c@1',
      '-: a@1',
      'B: b@1',
    ])
    expect(grid(arrange(items, [{ op: 'moveRow', row: 1, to: 3 }]))).toEqual([
      'B: b@1',
      'C: c@1',
      '-: a@1',
    ])
    expect(grid(arrange(items, [{ op: 'moveRow', row: 'b', after: 'C' }]))).toEqual([
      '-: a@1',
      'C: c@1',
      'B: b@1',
    ])
    expect(grid(arrange(items, [{ op: 'renameRow', row: 1, name: 'Desktop' }]))).toEqual([
      'Desktop: a@1',
      'B: b@1',
      'C: c@1',
    ])
  })

  it('keeps the other fields of each artboard and writes rows on them', () => {
    const items = [
      { id: 'a', name: 'A', group: 'Cover' },
      { id: 'b', name: 'B', group: 'Cover' },
    ]
    expect(arrange(items, [{ op: 'move', artboards: ['b'], below: 'a' }])).toEqual([
      { id: 'a', name: 'A', group: 'Cover' },
      { id: 'b', name: 'B', group: 'Cover', row: 'Row 2' },
    ])
  })

  it('refuses unknown artboards and rows, and moves that say too little or too much', () => {
    const items = arrange(strip('a', 'b'), [{ op: 'move', artboards: ['b'], row: 'Two' }])
    const fails = (moves: ArrangeMove[], message: RegExp) => {
      expect(() => arrange(items, moves)).toThrow(ArrangeError)
      expect(() => arrange(items, moves)).toThrow(message)
    }
    fails([{ op: 'move', artboards: ['nope'], below: 'a' }], /No artboard "nope".*a, b/)
    fails([{ op: 'move', artboards: ['a'], below: 'nope' }], /No artboard "nope"/)
    fails([{ op: 'move', artboards: ['a'], below: 'a' }], /relative to itself/)
    fails([{ op: 'move', artboards: ['a'] }], /Give one place/)
    fails([{ op: 'move', artboards: ['a'], below: 'b', row: 1 }], /Give one place/)
    fails([{ op: 'move', artboards: ['a'], below: 'b', column: 2 }], /`column` goes with `row`/)
    fails(
      [{ op: 'move', artboards: ['a'], row: 7 }],
      /no row 7: the rows are 1 \(unnamed\), 2 "Two"/,
    )
    fails([{ op: 'moveRow', row: 'Nope', to: 1 }], /no row "Nope"/)
    fails([{ op: 'moveRow', row: 1, to: 9 }], /row number from 1 to 2/)
    fails([{ op: 'renameRow', row: 1, name: 'two' }], /already named "Two"/)
    fails([{ op: 'renameRow', row: 1, name: '3' }], /only digits/)
    // The second move fails: the first does not count either, and the error says which.
    fails(
      [
        { op: 'move', artboards: ['a'], row: 2 },
        { op: 'move', artboards: ['x'], row: 2 },
      ],
      /^Move 2: No artboard "x"/,
    )
  })
})

describe('layoutVersion', () => {
  it('changes with the order, rows, columns and row names, not with other fields', () => {
    const items = [{ id: 'a', name: 'A' }, { id: 'b' }]
    const version = layoutVersion(items)
    expect(layoutVersion([{ id: 'a', name: 'Renamed' } as LayoutItem, { id: 'b' }])).toBe(version)
    expect(layoutVersion([{ id: 'b' }, { id: 'a' }])).not.toBe(version)
    expect(layoutVersion([{ id: 'a' }, { id: 'b', column: 4 }])).not.toBe(version)
    expect(layoutVersion([{ id: 'a' }, { id: 'b', row: 'Two' }])).not.toBe(version)
    expect(
      layoutVersion([
        { id: 'a', row: 'One' },
        { id: 'b', row: 'One' },
      ]),
    ).not.toBe(version)
  })
})

describe('restoreMoves', () => {
  const back = (previous: LayoutItem[], moves: ArrangeMove[]) => {
    const current = arrange(previous, moves)
    const undo = restoreMoves(current, previous)
    return { undo, restored: undo && grid(arrange(current, undo)) }
  }

  it('puts an artboard back next to its old neighbor', () => {
    const previous = strip('a', 'b', 'c')
    const { undo, restored } = back(previous, [{ op: 'move', artboards: ['a'], after: 'c' }])
    expect(undo).toEqual([{ op: 'move', artboards: ['a'], before: 'b' }])
    expect(restored).toEqual(grid(previous))
  })

  it('brings back a row the move emptied, with its name and place', () => {
    const previous: LayoutItem[] = [
      { id: 'a' },
      { id: 'x', row: 'Mobile', column: 2 },
      { id: 'y', row: 'Last' },
    ]
    const { undo, restored } = back(previous, [{ op: 'move', artboards: ['x'], after: 'a' }])
    expect(restored).toEqual(grid(previous))
    expect(undo).toEqual([
      { op: 'move', artboards: ['x'], row: 'Mobile', column: 2 },
      { op: 'moveRow', row: 'Mobile', to: 2 },
    ])
  })

  it('keeps an anchored column', () => {
    const previous: LayoutItem[] = [{ id: 'a' }, { id: 'b' }, { id: 'c', row: 'Two', column: 2 }]
    const { restored } = back(previous, [{ op: 'move', artboards: ['c'], before: 'a' }])
    expect(restored).toEqual(grid(previous))
  })

  it('places every artboard again when no single move does', () => {
    const previous: LayoutItem[] = [
      { id: 'a', row: 'One' },
      { id: 'b', row: 'One', column: 3 },
      { id: 'c', row: 'Two', column: 2 },
    ]
    const { undo, restored } = back(previous, [
      { op: 'move', artboards: ['a', 'c'], row: 'Three' },
      { op: 'renameRow', row: 'One', name: 'First' },
    ])
    expect(restored).toEqual(grid(previous))
    expect(undo?.at(-1)).toEqual({ op: 'renameRow', row: 2, name: 'Two' })
  })

  it('cannot bring back a row without a name', () => {
    const previous: LayoutItem[] = [{ id: 'a' }, { id: 'b', row: 'Two' }]
    expect(back(previous, [{ op: 'move', artboards: ['a'], row: 'Two' }]).undo).toBeUndefined()
  })

  it('answers no moves for the same layout', () => {
    expect(restoreMoves(strip('a', 'b'), strip('a', 'b'))).toEqual([])
  })
})
