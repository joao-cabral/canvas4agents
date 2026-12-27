import { describe, expect, test } from 'vitest'
import { liveArtboards, nextZoomedOut, type ResidencyInput } from './residency.js'

// Mistakes here do not show right away: an artboard that should sleep keeps spending memory, or
// the one being edited turns into an image and selection and comments stop answering.

// A 1600 × 1000 canvas; four 1280 px artboards side by side with 64 px between them.
const BOX = { width: 1600, height: 1000 }
const ITEMS = ['a', 'b', 'c', 'd'].map((id, index) => ({
  id,
  left: index * 1344,
  width: 1280,
  height: 4000,
}))
const none = new Set<string>()

function decide(input: Partial<ResidencyInput>) {
  return [
    ...liveArtboards({
      items: ITEMS,
      camera: { x: 32, y: 100, zoom: 1 },
      box: BOX,
      pinned: none,
      focused: none,
      fresh: none,
      failed: none,
      previous: none,
      zoomedOut: false,
      hold: false,
      ...input,
    }),
  ].sort()
}

describe('artboard residency', () => {
  test('at 100% only what is on screen (with margin) is live', () => {
    const fresh = new Set(['a', 'b', 'c', 'd'])
    // `b` starts at 1376 px (on screen); `c` at 2720, past the wake margin (1600 + 400).
    expect(decide({ fresh })).toEqual(['a', 'b'])
    // Never mounted and off screen: neither live nor still (nothing to swap).
    expect(decide({})).toEqual(['a', 'b'])
  })

  test('a live artboard only becomes a still once a fresh still exists and no gesture runs', () => {
    const previous = new Set(['a', 'b', 'c', 'd'])
    // `c` (2720 px) and `d` (4064 px) are past even the keep margin (2560); only `d` has a still.
    expect(decide({ previous })).toEqual(['a', 'b', 'c', 'd'])
    expect(decide({ previous, fresh: new Set(['d']) })).toEqual(['a', 'b', 'c'])
    expect(decide({ previous, fresh: new Set(['d']), hold: true })).toEqual(['a', 'b', 'c', 'd'])
  })

  test('the keep margin is wider than the wake margin, so panning at the edge does not flicker', () => {
    const fresh = new Set(['a', 'b', 'c', 'd'])
    const camera = { x: -1800, y: 100, zoom: 1 }
    // `d` starts at 2232 px: past the wake margin (2000), inside the keep margin (2560).
    // `a` ends at -520 px, past the left margin (-400).
    expect(decide({ fresh, camera })).toEqual(['b', 'c'])
    expect(decide({ fresh, camera, previous: new Set(['d']) })).toEqual(['b', 'c', 'd'])
  })

  test('zoomed out, every artboard with a fresh still sleeps, except the pinned ones', () => {
    const camera = { x: 32, y: 100, zoom: 0.25 }
    const all = new Set(['a', 'b', 'c', 'd'])
    expect(decide({ camera, zoomedOut: true, fresh: all, previous: all })).toEqual([])
    // The chosen one (`focused`) sleeps too; the one with an element being edited (`pinned`) not.
    expect(
      decide({
        camera,
        zoomedOut: true,
        fresh: all,
        previous: all,
        focused: new Set(['a']),
        pinned: new Set(['b']),
      }),
    ).toEqual(['b'])
    // On screen without a fresh still (content changed): live until it renders one.
    expect(decide({ camera, zoomedOut: true, fresh: new Set(['a', 'b', 'c']) })).toEqual(['d'])
  })

  // Measured: four live at once leave the iframes' process at their peak for good; one at a time
  // does not. If the queue became "all at once", memory would grow back with no visible error.
  test('zoomed out, artboards that only need a still are rendered one at a time', () => {
    const out = { camera: { x: 32, y: 100, zoom: 0.25 }, zoomedOut: true }
    // Opened zoomed out, no stills: only one wakes, the nearest to the middle of the screen, and
    // not while its still is being looked for in the store.
    expect(decide(out)).toEqual(['c'])
    expect(decide({ ...out, looking: new Set(['c']) })).toEqual(['b'])
    // `a` still rendering: the queue waits.
    expect(decide({ ...out, previous: new Set(['a']) })).toEqual(['a'])
    // `a` ready: it sleeps and the next one wakes.
    expect(decide({ ...out, previous: new Set(['a']), fresh: new Set(['a', 'c']) })).toEqual(['b'])
    // `b` cannot render (stays live) and does not hold `c`'s turn.
    expect(
      decide({ ...out, previous: new Set(['b']), fresh: new Set(['a']), failed: new Set(['b']) }),
    ).toEqual(['b', 'c'])
  })

  // A better image is never worth a blank page, a stutter mid-zoom, or many live pages at once.
  test('better stills come last, one at a time, and not while the camera moves', () => {
    const all = new Set(['a', 'b', 'c', 'd'])
    const out = {
      camera: { x: 32, y: 100, zoom: 0.25 },
      zoomedOut: true,
      fresh: all,
      improvable: new Set(['a', 'b']),
    }
    expect(decide(out)).toEqual(['b'])
    expect(decide({ ...out, moving: true })).toEqual([])
    expect(decide({ ...out, fresh: new Set(['a', 'b', 'c']) })).toEqual(['d'])
    // The one loaded for its first still goes on instead of loading again.
    expect(decide({ ...out, previous: new Set(['a']) })).toEqual(['a'])
    // Also when its height moves the camera: it woke and slept for ever.
    expect(decide({ ...out, previous: new Set(['a']), moving: true })).toEqual(['a'])
    // Zooming out, the pages that were live stay until they have the still they need.
    const leaving = { ...out, previous: all, leaving: all }
    expect(decide({ ...leaving, moving: true })).toEqual(['a', 'b', 'c', 'd'])
    expect(decide(leaving)).toEqual(['a', 'b'])
  })

  test('the zoom threshold has hysteresis', () => {
    const path = [1, 0.48, 0.44, 0.47, 0.49, 0.5, 0.46]
    let zoomedOut = false
    const states = path.map((zoom) => {
      zoomedOut = nextZoomedOut(zoom, zoomedOut)
      return zoomedOut
    })
    expect(states).toEqual([false, false, true, true, true, false, false])
  })
})
