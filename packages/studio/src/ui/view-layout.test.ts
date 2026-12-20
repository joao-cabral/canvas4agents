import { describe, expect, test } from 'vitest'
import { scaleHostContext, scaleViewSize } from './page-zoom-relay.js'
import { INLINE_STUDIO_HEIGHT, viewLayout } from './view-layout.js'

// In a side panel the Studio must fill the panel, in a chat it must stay a compact card or a
// Studio of a fixed height, and the size it reports must never make the host shrink the frame.

const both = ['inline', 'fullscreen']
const fill = { kind: 'studio', height: '100vh' }
const inlineFill = { kind: 'studio', height: `max(${INLINE_STUDIO_HEIGHT}px, 100vh)` }

describe('the View layout', () => {
  test('inline in a host with full screen is the card', () => {
    expect(viewLayout({ displayMode: 'inline', availableDisplayModes: both })).toEqual({
      kind: 'card',
    })
    expect(viewLayout({ displayMode: 'pip', availableDisplayModes: both }).kind).toBe('card')
  })

  test('inline in a host without full screen is the whole Studio (it draws the captures)', () => {
    expect(viewLayout({ displayMode: 'inline', availableDisplayModes: ['inline'] }).kind).toBe(
      'studio',
    )
    expect(viewLayout({ displayMode: 'inline' }).kind).toBe('studio')
    expect(viewLayout(undefined).kind).toBe('studio')
  })

  test('a fixed height is filled exactly', () => {
    const context = {
      displayMode: 'fullscreen',
      availableDisplayModes: both,
      containerDimensions: { height: 1030, width: 1380 },
    }
    expect(viewLayout(context)).toEqual({ kind: 'studio', height: '1030px' })
    // Inline with no full screen too.
    expect(viewLayout({ displayMode: 'inline', containerDimensions: { height: 500 } })).toEqual({
      kind: 'studio',
      height: '500px',
    })
  })

  test('a maxHeight only: the max, or the frame when it is taller', () => {
    expect(
      viewLayout({ displayMode: 'fullscreen', containerDimensions: { maxHeight: 1030 } }),
    ).toEqual({ kind: 'studio', height: 'max(1030px, 100vh)' })
  })

  test('a huge maxHeight is no limit: full screen fills the frame', () => {
    expect(
      viewLayout({ displayMode: 'fullscreen', containerDimensions: { maxHeight: 5000 } }),
    ).toEqual(fill)
    // Inline (no full screen to open): the default height, or the frame when taller.
    expect(viewLayout({ displayMode: 'inline', containerDimensions: { maxHeight: 5000 } })).toEqual(
      inlineFill,
    )
  })

  test('no dimensions at all (a host panel): the frame, never less', () => {
    expect(viewLayout({ displayMode: 'fullscreen', availableDisplayModes: both })).toEqual(fill)
    expect(viewLayout({ displayMode: 'inline', availableDisplayModes: ['inline'] })).toEqual(
      inlineFill,
    )
    expect(viewLayout(undefined)).toEqual(inlineFill)
    expect(viewLayout({ displayMode: 'fullscreen', containerDimensions: { height: 0 } })).toEqual(
      fill,
    )
  })

  test('with page zoom, "no limit" is judged in the host px', () => {
    // 5000 at 33%: 1667 in the View's px, still no limit.
    const zoom = 1 / 3
    const context = scaleHostContext(
      { displayMode: 'fullscreen', containerDimensions: { maxHeight: 5000 } },
      zoom,
    )
    expect(viewLayout(context, zoom)).toEqual(fill)
    // A real cap stays one at 200%: 800 host px are 1600 View px.
    const capped = scaleHostContext(
      { displayMode: 'fullscreen', containerDimensions: { maxHeight: 800 } },
      2,
    )
    expect(viewLayout(capped, 2)).toEqual({ kind: 'studio', height: 'max(1600px, 100vh)' })
    // A fixed height in the View's px.
    const fixed = scaleHostContext(
      { displayMode: 'fullscreen', containerDimensions: { height: 1030 } },
      1.25,
    )
    expect(viewLayout(fixed, 1.25)).toEqual({ kind: 'studio', height: '1287.5px' })
  })
})

describe('the size a View that fills its frame reports', () => {
  test('is the frame again, at any zoom: no frame that grows a px each time', () => {
    for (const zoom of [0.8, 0.9, 1.1, 1.25, 1.5, 1.75, 3]) {
      let host = 1030
      for (let round = 0; round < 5; round++) {
        // The frame inside the shell is `100vh * zoom` of the host's frame.
        const inner = host * zoom
        host = (scaleViewSize({ width: 1, height: inner }, zoom) as { height: number }).height
      }
      expect(host).toBe(1030)
    }
  })
})
