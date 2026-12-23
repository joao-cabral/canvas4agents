import { describe, expect, it } from 'vitest'
import { gridPlaces } from '../react/canvas/grid.js'
import { ArrangeError, arrange, layoutRows, layoutVersion, restoreMoves } from './arrange.js'
import { type ScreenVersion, screenStatus, screensOf, syncScreen, withSync } from './screens.js'

// The versions of a screen are one thing on the canvas: no move may split them, and the notice
// must name the ones really behind, also after some of them were brought up to date.

const ios = { id: 'ios', platform: 'ios', screen: 'Home' } as const
const android = { id: 'android', platform: 'android', screen: 'Home' } as const
const web = { id: 'web', platform: 'web', screen: 'Home' } as const
const items = [ios, android, web, { id: 'x' }, { id: 'y' }]
const grid = (list: Parameters<typeof layoutRows>[0]) =>
  layoutRows(list).map((row) => row.cells.map((cell) => `${cell.item.id}@${cell.column}`).join(' '))

describe('a screen in the layout', () => {
  it('is one column, and moves whole whichever version is named', () => {
    expect(grid(items)).toEqual(['ios@1 android@1 web@1 x@2 y@3'])
    for (const id of ['ios', 'android', 'web']) {
      expect(grid(arrange(items, [{ op: 'move', artboards: [id], after: 'x' }]))).toEqual([
        'x@1 ios@2 android@2 web@2 y@3',
      ])
      expect(grid(arrange(items, [{ op: 'move', artboards: [id], below: 'x' }]))).toEqual([
        'x@1 y@2',
        'ios@1 android@1 web@1',
      ])
    }
  })

  it('lets nothing in between, and its versions change places', () => {
    for (const ref of ['ios', 'android', 'web']) {
      expect(grid(arrange(items, [{ op: 'move', artboards: ['y'], after: ref }]))).toEqual([
        'ios@1 android@1 web@1 y@2 x@3',
      ])
      expect(grid(arrange(items, [{ op: 'move', artboards: ['y'], before: ref }]))).toEqual([
        'y@1 ios@2 android@2 web@2 x@3',
      ])
      expect(grid(arrange(items, [{ op: 'move', artboards: ['x', 'y'], below: ref }]))).toEqual([
        'ios@1 android@1 web@1',
        'x@1 y@2',
      ])
    }
    expect(grid(arrange(items, [{ op: 'move', artboards: ['ios'], after: 'web' }]))).toEqual([
      'android@1 web@1 ios@1 x@2 y@3',
    ])
    for (const artboards of [['ios'], ['x', 'x']]) {
      expect(() => arrange(items, [{ op: 'move', artboards, after: 'ios' }])).toThrow(ArrangeError)
    }
  })

  it('finds the moves that undo one', () => {
    for (const move of [
      { op: 'move', artboards: ['ios'], after: 'y' },
      { op: 'move', artboards: ['android'], below: 'x' },
      { op: 'move', artboards: ['ios'], after: 'web' },
      { op: 'move', artboards: ['x'], before: 'ios' },
      { op: 'move', artboards: ['web'], row: 'New', column: 3 },
    ] as const) {
      const moved = arrange(items, [move])
      const undo = restoreMoves(moved, items)
      expect(undo).toBeDefined()
      expect(layoutVersion(arrange(moved, undo ?? []))).toBe(layoutVersion(items))
    }
  })

  it('draws phones first and windows in two columns, clear of what follows', () => {
    const size = { width: 100, height: 200 }
    const all = [
      { ...web, ...size },
      { ...ios, ...size },
      { id: 'mac', platform: 'macos', screen: 'Home', ...size },
      { id: 'win', platform: 'windows', screen: 'Home', ...size },
      { id: 'x', ...size },
      { id: 'under', row: 'Two', ...size },
    ] as const
    expect(Object.fromEntries(gridPlaces(all, 64, 480))).toEqual({
      ios: { left: 0, top: 0 },
      web: { left: 196, top: 0 },
      mac: { left: 392, top: 0 },
      win: { left: 196, top: 440 },
      x: { left: 556, top: 0 },
      under: { left: 0, top: 1120 },
    })
  })

  it('needs two platforms', () => {
    expect(screensOf([ios, { ...ios, id: 'ios-2' }])).toEqual([])
    expect(screensOf([ios, { id: 'z', screen: 'Home' }])).toEqual([])
  })
})

describe('which versions are behind', () => {
  const start = (): ScreenVersion[] =>
    ['ios', 'android', 'web'].map((id) => ({ id, version: '1', synced: '1' }))
  const change = (members: ScreenVersion[], id: string, version: string) =>
    members.map((item) => (item.id === id ? { ...item, version } : item))
  const sync = (members: ScreenVersion[], ...ids: string[]) => {
    const next = syncScreen(members, ids)
    return members.map((item) => withSync(item, next.get(item.id) ?? {}))
  }

  it('brings them up to date one at a time', () => {
    let screen = change(start(), 'ios', '2')
    expect(screenStatus(screen)).toEqual({ changed: ['ios'], behind: ['android', 'web'] })
    screen = sync(change(screen, 'android', '2'), 'android')
    expect(screenStatus(screen)).toEqual({ changed: ['ios'], behind: ['web'] })
    // Another change of iOS leaves both behind again.
    expect(screenStatus(change(screen, 'ios', '3')).behind).toEqual(['android', 'web'])
    screen = sync(change(screen, 'web', '2'), 'web')
    expect(screenStatus(screen)).toEqual({ changed: [], behind: [] })
    expect(screen.every((item) => item.synced === item.version && !item.matches)).toBe(true)
  })

  it('shows every one that changed on its own, until one is the base', () => {
    let screen = change(change(start(), 'ios', '2'), 'web', '2')
    expect(screenStatus(screen)).toEqual({
      changed: ['ios', 'web'],
      behind: ['ios', 'android', 'web'],
    })
    // From iOS: the web version takes its change, and its own is over.
    screen = sync(change(screen, 'web', '3'), 'web')
    expect(screenStatus(screen)).toEqual({ changed: ['ios'], behind: ['android'] })
    expect(screenStatus(sync(screen, 'ios', 'android', 'web')).behind).toEqual([])
  })

  it('keeps a change open when only its own author calls it done', () => {
    const screen = sync(change(start(), 'ios', '2'), 'ios')
    expect(screenStatus(screen).behind).toEqual(['android', 'web'])
  })

  it('does not take an artboard that never recorded a version as changed', () => {
    const [first, ...rest] = start()
    const old = { id: first?.id ?? '', version: '9' }
    expect(screenStatus([old, ...rest])).toEqual({ changed: [], behind: [] })
  })
})
