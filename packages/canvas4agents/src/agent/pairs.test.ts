import { describe, expect, it } from 'vitest'
import { ArrangeError, arrange, layoutRows, layoutVersion, restoreMoves } from './arrange.js'
import { pairStatus, pairsOf } from './pairs.js'

// The iOS and Android versions of a screen are one thing on the canvas: no move may split them,
// and the notice must name the version that is really behind.

const ios = { id: 'ios', platform: 'ios', pair: 'Home' } as const
const android = { id: 'android', platform: 'android', pair: 'Home' } as const
const items = [ios, android, { id: 'x' }, { id: 'y' }]
const grid = (list: Parameters<typeof layoutRows>[0]) =>
  layoutRows(list).map((row) => row.cells.map((cell) => `${cell.item.id}@${cell.column}`).join(' '))

describe('pairs in the layout', () => {
  it('moves the two together, whichever is named', () => {
    for (const id of ['ios', 'android']) {
      expect(grid(arrange(items, [{ op: 'move', artboards: [id], after: 'x' }]))).toEqual([
        'x@1 ios@2 android@3 y@4',
      ])
      expect(grid(arrange(items, [{ op: 'move', artboards: [id], below: 'x' }]))).toEqual([
        'x@1 y@2',
        'ios@1 android@2',
      ])
    }
  })

  it('puts nothing between them, and lets them change places', () => {
    expect(grid(arrange(items, [{ op: 'move', artboards: ['y'], after: 'ios' }]))).toEqual([
      'ios@1 android@2 y@3 x@4',
    ])
    expect(grid(arrange(items, [{ op: 'move', artboards: ['y'], before: 'android' }]))).toEqual([
      'y@1 ios@2 android@3 x@4',
    ])
    expect(grid(arrange(items, [{ op: 'move', artboards: ['ios'], after: 'android' }]))).toEqual([
      'android@1 ios@2 x@3 y@4',
    ])
    expect(() => arrange(items, [{ op: 'move', artboards: ['ios'], after: 'ios' }])).toThrow(
      ArrangeError,
    )
  })

  it('finds the moves that undo one', () => {
    for (const move of [
      { op: 'move', artboards: ['ios'], after: 'y' },
      { op: 'move', artboards: ['android'], below: 'x' },
      { op: 'move', artboards: ['ios'], after: 'android' },
      { op: 'move', artboards: ['x'], before: 'ios' },
    ] as const) {
      const moved = arrange(items, [move])
      const undo = restoreMoves(moved, items)
      expect(undo).toBeDefined()
      expect(layoutVersion(arrange(moved, undo ?? []))).toBe(layoutVersion(items))
    }
  })

  it('needs one of each platform', () => {
    expect(pairsOf([ios, { ...ios, id: 'ios-2' }])).toEqual([])
    expect(pairsOf([ios, { id: 'z', pair: 'Home' }])).toEqual([])
  })
})

describe('pairStatus', () => {
  it('says which one is behind', () => {
    const at = (id: string, version: string) => ({ id, version, synced: '1' })
    expect(pairStatus(at('a', '1'), at('b', '1'))).toEqual({ state: 'synced' })
    expect(pairStatus(at('a', '2'), at('b', '1'))).toEqual({ state: 'behind', behind: 'b' })
    expect(pairStatus(at('a', '1'), at('b', '2'))).toEqual({ state: 'behind', behind: 'a' })
    expect(pairStatus(at('a', '2'), at('b', '2'))).toEqual({ state: 'both' })
    // An older file that never recorded it is not a change.
    expect(pairStatus({ id: 'a', version: '2' }, at('b', '1'))).toEqual({ state: 'synced' })
  })
})
