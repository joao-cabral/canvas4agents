import { describe, expect, test } from 'vitest'
import {
  CARD_FOCUS_WIDTH,
  CARD_MIN_HEIGHT,
  CARD_MIN_WIDTH,
  CARD_PAD,
  CARD_ROW_GAP,
  CARD_TOP,
  cardLayout,
  guessHeight,
} from './card-layout.js'

// The inline card is a piece of the canvas: one scale for every artboard (so their sizes compare),
// legible for the one edited last, with the tiny ones raised to a size you can see and click.

const wide = { width: 950, height: 280 }
const byId = (layout: ReturnType<typeof cardLayout>, id: string) => {
  const item = layout.items.find((entry) => entry.id === id)
  if (!item) throw new Error(`no ${id}`)
  return item
}

describe('cardLayout', () => {
  test('one shared scale, legible for the focused artboard, with a peek of the next one', () => {
    const layout = cardLayout(
      [
        { id: 'home', width: 1280, height: 2400 },
        { id: 'mobile', width: 390, height: 1280 },
        { id: 'cover', width: 1500, height: 500 },
      ],
      { ...wide, focus: 'home' },
    )
    const scales = new Set(layout.items.map((item) => item.scale))
    expect(scales.size).toBe(1)
    expect(byId(layout, 'home').width).toBe(CARD_FOCUS_WIDTH)
    // The mobile page keeps its size relative to the desktop one.
    expect(byId(layout, 'mobile').width).toBe(Math.round(390 * layout.scale))
    // In a narrow chat the focused one leaves room for part of the next.
    const narrow = cardLayout(
      [
        { id: 'home', width: 1280, height: 2400 },
        { id: 'pricing', width: 1280, height: 800 },
      ],
      { width: 380, height: 260, focus: 'home' },
    )
    expect(byId(narrow, 'home').width).toBeLessThan(380 - 2 * CARD_PAD)
    expect(byId(narrow, 'pricing').x).toBeLessThan(380)
  })

  test('a tall page is cropped at the card, not shrunk', () => {
    const layout = cardLayout(
      [
        { id: 'landing', width: 1280, height: 9000 },
        { id: 'pricing', width: 1280, height: 300 },
      ],
      { ...wide, focus: 'landing' },
    )
    const landing = byId(layout, 'landing')
    const pricing = byId(layout, 'pricing')
    expect(landing.scale).toBe(pricing.scale)
    expect(landing.cropped).toBe(true)
    expect(landing.height).toBe(wide.height - CARD_TOP - 8)
    expect(pricing.cropped).toBe(false)
    expect(pricing.height).toBe(Math.round(300 * pricing.scale))
  })

  test('an artboard too small to read gets a scale of its own, within limits', () => {
    const layout = cardLayout(
      [
        { id: 'home', width: 1280, height: 2000 },
        { id: 'badge', width: 120, height: 40 },
        { id: 'bar', width: 1280, height: 20 },
      ],
      { ...wide, focus: 'home' },
    )
    const badge = byId(layout, 'badge')
    expect(badge.scale).toBeGreaterThan(layout.scale)
    expect(badge.width).toBeGreaterThanOrEqual(CARD_MIN_WIDTH)
    expect(badge.height).toBeGreaterThanOrEqual(CARD_MIN_HEIGHT)
    // A wide, low bar stays a bar: no wider than the focused artboard; its box is still visible.
    const bar = byId(layout, 'bar')
    expect(bar.width).toBeLessThanOrEqual(CARD_FOCUS_WIDTH)
    expect(bar.height).toBe(CARD_MIN_HEIGHT)
  })

  test('starts scrolled to the focused artboard; one artboard sits in the middle', () => {
    const boards = Array.from({ length: 12 }, (_, index) => ({
      id: `a${index}`,
      width: 1280,
      height: 900,
    }))
    const layout = cardLayout(boards, { ...wide, focus: 'a7' })
    expect(layout.contentWidth).toBeGreaterThan(wide.width)
    expect(layout.scrollLeft).toBe(byId(layout, 'a7').x - CARD_PAD)
    const last = cardLayout(boards, { ...wide, focus: 'a11' })
    expect(last.scrollLeft).toBe(last.contentWidth - wide.width)

    const one = cardLayout([{ id: 'home', width: 1280, height: 2000 }], wide)
    const home = byId(one, 'home')
    expect(home.x).toBe(Math.round((wide.width - home.width) / 2))
    expect(one.scrollLeft).toBe(0)
  })

  test('small artboards that all fit grow a little, not to fill the card', () => {
    const layout = cardLayout(
      [
        { id: 'a', width: 400, height: 300 },
        { id: 'b', width: 400, height: 300 },
      ],
      { ...wide, focus: 'a' },
    )
    expect(layout.scale).toBeLessThanOrEqual(0.6)
    expect(layout.contentWidth).toBe(wide.width)
  })

  test('a page not drawn yet is guessed by its width', () => {
    expect(guessHeight(390)).toBeGreaterThan(390)
    expect(guessHeight(1280)).toBe(900)
    expect(cardLayout([], wide).items).toEqual([])
  })

  test('rows stack with their columns lined up, at the shared scale', () => {
    const layout = cardLayout(
      [
        { id: 'cover', width: 390, height: 800 },
        { id: 'a', width: 1280, height: 2400 },
        { id: 'b', width: 1280, height: 900 },
        { id: 'a2', width: 1280, height: 900, row: 'Row 2', column: 2 },
      ],
      { ...wide, focus: 'a' },
    )
    const a = byId(layout, 'a')
    const a2 = byId(layout, 'a2')
    expect(a2.x).toBe(a.x)
    expect(a2.scale).toBe(a.scale)
    expect(a.y).toBe(CARD_TOP)
    // A2 right under A; A and A2 share the column's room, the tall A is cropped.
    expect(a2.y).toBe(Math.round(CARD_TOP + a.height + CARD_ROW_GAP))
    expect(a.cropped).toBe(true)
    expect(a2.y + a2.height).toBeLessThanOrEqual(280)
    expect(layout.moreRows).toBe(0)
  })

  test('a column stacks: under a short cover next to a tall page, the next sits right under it', () => {
    const layout = cardLayout(
      [
        { id: 'home', width: 1280, height: 4200 },
        { id: 'a', width: 1500, height: 200 },
        { id: 'b', width: 1500, height: 200, row: 'Row 2', column: 2 },
      ],
      { ...wide, focus: 'home' },
    )
    const home = byId(layout, 'home')
    const a = byId(layout, 'a')
    const b = byId(layout, 'b')
    expect(b.x).toBe(a.x)
    // A keeps its height; B starts right under it, not under the cropped Home.
    expect(a.cropped).toBe(false)
    expect(a.height).toBe(Math.round(200 * layout.scale))
    expect(b.y).toBe(a.y + a.height + CARD_ROW_GAP)
    expect(b.y + b.height).toBeLessThanOrEqual(wide.height)
    // Home has its column to itself: cropped at the card's bottom.
    expect(home.cropped).toBe(true)
    expect(home.height).toBe(wide.height - CARD_TOP - 8)
  })

  test('rows past the room are left out and counted, keeping the focused row', () => {
    const boards = [
      { id: 'r1', width: 1280 },
      { id: 'r2', width: 1280, row: 'Two' },
      { id: 'r3', width: 1280, row: 'Three' },
      { id: 'r4', width: 1280, row: 'Four' },
    ]
    const top = cardLayout(boards, { ...wide, focus: 'r1' })
    expect(top.items.map((item) => item.id)).toEqual(['r1', 'r2'])
    expect(top.moreRows).toBe(2)
    const focused = cardLayout(boards, { ...wide, focus: 'r4' })
    expect(focused.items.map((item) => item.id)).toEqual(['r3', 'r4'])
    // A 240 px panel still fits: boxes inside the card's height, a peek of the next column.
    const narrow = cardLayout([...boards, { id: 'r1b', width: 1280 }], {
      width: 240,
      height: 260,
      focus: 'r1',
    })
    for (const item of narrow.items) expect(item.y + item.height).toBeLessThanOrEqual(260)
    expect(byId(narrow, 'r1').width).toBeLessThan(240 - 2 * CARD_PAD)
    expect(byId(narrow, 'r1b').x).toBeLessThan(240)
  })
})
