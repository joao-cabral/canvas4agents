// Where the inline card's artboards go: a piece of the canvas, every artboard at one scale, in
// columns lined up across the file's rows, each column a stack (an artboard right under the one
// above it), as the Studio shows them. Pure (no DOM) so the rules are tested on their own.

import { layoutRows } from 'canvas4agents/agent'

export type CardBoard = {
  id: string
  /** Page width in px. */
  width: number
  /** Page height in px, as measured; unknown until the page has drawn. */
  height?: number
  /** Its row and column anchor in the file's layout (`layoutRows`). */
  row?: string
  column?: number
}

export type CardLayoutOptions = {
  /** The card's width in CSS px. */
  width: number
  /** The card's height in CSS px. */
  height: number
  /** The artboard to make legible and to start the row at (the one edited last). */
  focus?: string
}

export type CardItem = {
  id: string
  /** Left and top of the page (not its name) in the row, CSS px. */
  x: number
  y: number
  /** The page's box on the card: its width, and its height cropped to the card. */
  width: number
  height: number
  /** Page px → CSS px. The shared scale, or more for an artboard too small to read at it. */
  scale: number
  /** Taller than the room: cut at the card's bottom (with a fade). */
  cropped: boolean
}

export type CardLayout = {
  /** The shared scale. */
  scale: number
  items: CardItem[]
  /** The row's width, CSS px (wider than the card: it scrolls). */
  contentWidth: number
  /** Where the row starts scrolled, so the focused artboard is in view. */
  scrollLeft: number
  /** Rows of the file the card has no room for (their artboards are left out). */
  moreRows: number
}

/** Room above the pages: the pills, then the names. */
export const CARD_TOP = 76
/** Between the card's sides and the row. */
export const CARD_PAD = 24
/** Between two artboards. */
export const CARD_GAP = 24
/** The focused artboard's width on the card, at most (and the card's width, less the sides). */
export const CARD_FOCUS_WIDTH = 440
/** With more than one artboard, the focused one leaves this much of the card to the next (a peek). */
export const CARD_PEEK = 0.78
/** Never larger than this: a small page is not blown up past it. */
export const CARD_MAX_SCALE = 0.6
/** An artboard narrower or lower than this at the shared scale gets a scale of its own. */
export const CARD_MIN_WIDTH = 72
export const CARD_MIN_HEIGHT = 40
/** An outlier is scaled up at most this much (a 20 px icon stays a small icon). */
export const CARD_MAX_OUTLIER_SCALE = 4

/** Between an artboard and the one under it: the name of the one under. */
export const CARD_ROW_GAP = 26
/**
 * An artboard is never cropped lower than this on the card: past the rows whose artboards fit
 * that high, rows are left out (`moreRows`).
 */
export const CARD_MIN_ROW_HEIGHT = 56

/** A page's height before it has drawn: a phone is long, a wide page about a screen. */
export function guessHeight(width: number): number {
  return width <= 600 ? Math.round(width * 1.8) : 900
}

/**
 * The card's layout. The scale is shared, as on the canvas, and chosen so the focused artboard
 * (else the first) is legible: {@link CARD_FOCUS_WIDTH} wide, or the card's width (less a peek
 * of the next one, {@link CARD_PEEK}); when every column fits the card at a larger scale, that
 * one, up to 1.2 times as large. An artboard that would be smaller than
 * {@link CARD_MIN_WIDTH} × {@link CARD_MIN_HEIGHT} at it is scaled up to that (only these
 * outliers differ). The rows shown are as many as stay {@link CARD_MIN_ROW_HEIGHT} high,
 * starting with the focused one's row when the first ones leave it out; their artboards stack per
 * column, as on the canvas (`gridPlaces`). A column shares the room below the pills: its pages keep
 * their height while they fit, and the tallest are cropped to an even share of what is left (a
 * short cover keeps its height, and the one under it sits right under it, next to a tall page
 * cropped at the card's bottom). A cropped page is cut, not shrunk.
 */
export function cardLayout(boards: readonly CardBoard[], options: CardLayoutOptions): CardLayout {
  const room = Math.max(1, options.height - CARD_TOP - 8)
  const inner = Math.max(1, options.width - 2 * CARD_PAD)
  if (!boards.length) {
    return { scale: 1, items: [], contentWidth: options.width, scrollLeft: 0, moreRows: 0 }
  }
  const focus = boards.find((board) => board.id === options.focus) ?? boards[0]
  const focusWidth = Math.max(1, focus?.width ?? 1)
  const rows = layoutRows(boards)
  // The widest artboard of each column, in page px.
  const columns: number[] = []
  for (const row of rows) {
    for (const { item, column } of row.cells) {
      columns[column - 1] = Math.max(columns[column - 1] ?? 0, Math.max(1, item.width))
    }
  }
  const used = columns.filter((width) => width > 0)
  // With others to the side, some of the next one shows: the row reads as one that scrolls.
  const beside = used.length > 1 ? inner * CARD_PEEK : inner
  const legible = Math.min(CARD_FOCUS_WIDTH, beside) / focusWidth
  const total = used.reduce((sum, width) => sum + width, 0)
  const fitAll = (inner - CARD_GAP * (used.length - 1)) / total
  // Fitting every artboard may grow them a little, not much: past that, one or two artboards
  // would fill the card with their top and no longer read as a piece of the canvas.
  const scale = Math.min(CARD_MAX_SCALE, Math.max(legible, Math.min(fitAll, legible * 1.2)))

  // The rows that fit, from the focused one's row when the first ones would leave it out.
  const fits = Math.max(1, Math.floor((room + CARD_ROW_GAP) / (CARD_MIN_ROW_HEIGHT + CARD_ROW_GAP)))
  const shownCount = Math.min(rows.length, fits)
  const focusRow = rows.findIndex((row) => row.cells.some((cell) => cell.item.id === focus?.id))
  const start = focusRow >= shownCount ? focusRow - shownCount + 1 : 0
  const shown = rows.slice(start, start + shownCount)

  const sized = shown.map((row) =>
    row.cells.map(({ item: board, column }) => {
      const width = Math.max(1, board.width)
      const height = Math.max(1, board.height ?? guessHeight(width))
      // Too small to read at the shared scale: up to the minimum, never past the legible width
      // (a wide, low bar stays a bar) nor CARD_MAX_OUTLIER_SCALE.
      const own = Math.max(scale, CARD_MIN_WIDTH / width, CARD_MIN_HEIGHT / height)
      const ceiling = Math.max(
        scale,
        Math.min(CARD_MAX_OUTLIER_SCALE, Math.min(CARD_FOCUS_WIDTH, inner) / width),
      )
      const at = Math.min(own, ceiling)
      const full = height * at
      // A very low page keeps a box you can see and click (its ground fills the rest).
      return { board, column, width, at, full, box: Math.max(full, CARD_MIN_HEIGHT) }
    }),
  )
  // Each column's tallest pages are cropped to what its stack leaves them.
  const stacks = new Map<number, number[]>()
  for (const { column, box } of sized.flat())
    stacks.set(column, [...(stacks.get(column) ?? []), box])
  const caps = new Map(
    [...stacks].map(([column, boxes]) => [
      column,
      evenCap(boxes, room - CARD_ROW_GAP * (boxes.length - 1)),
    ]),
  )
  const bottom = CARD_TOP + room
  /** Where the next artboard of each column starts: under its last one. */
  const next = new Map<number, number>()
  let floor = CARD_TOP
  const placed = sized.map((row) => {
    let shortest = Number.POSITIVE_INFINITY
    const cells = row.map(({ board, column, width, at, full, box }) => {
      // Nothing above it in its column: under the row before, as on the canvas.
      const y = Math.max(next.get(column) ?? CARD_TOP, floor)
      const height = Math.max(1, Math.min(box, caps.get(column) ?? box, bottom - y))
      next.set(column, y + height + CARD_ROW_GAP)
      shortest = Math.min(shortest, y + height + CARD_ROW_GAP)
      const item: CardItem = {
        id: board.id,
        x: 0,
        y: Math.round(y),
        width: Math.round(width * at),
        height: Math.round(height),
        scale: at,
        cropped: full > height + 0.5,
      }
      return { item, column }
    })
    floor = shortest
    return cells
  })
  // Columns line up across the rows shown, each as wide as its widest box there.
  const boxes: number[] = []
  for (const { item, column } of placed.flat()) {
    boxes[column - 1] = Math.max(boxes[column - 1] ?? 0, item.width)
  }
  const lefts: number[] = []
  let x = CARD_PAD
  for (let index = 0; index < boxes.length; index++) {
    lefts[index] = x
    if (boxes[index]) x += (boxes[index] as number) + CARD_GAP
  }
  const items = placed
    .flat()
    .map(({ item, column }) => ({ ...item, x: lefts[column - 1] ?? CARD_PAD }))
  const contentWidth = Math.max(options.width, x - CARD_GAP + CARD_PAD)
  // One artboard narrower than the card: in the middle, as the canvas fits one.
  if (items.length === 1 && items[0] && contentWidth === options.width) {
    items[0].x = Math.round((options.width - items[0].width) / 2)
  }
  const target = items.find((item) => item.id === focus?.id)
  const scrollLeft = target
    ? Math.max(0, Math.min(contentWidth - options.width, target.x - CARD_PAD))
    : 0
  return { scale, items, contentWidth, scrollLeft, moreRows: rows.length - shown.length }
}

/**
 * The height the tallest of `heights` are cropped to so they all fit in `room`: the same for each
 * of them, the others keep theirs; `Infinity` when they fit as they are.
 */
function evenCap(heights: readonly number[], room: number): number {
  const sorted = [...heights].sort((a, b) => a - b)
  let left = room
  for (const [index, height] of sorted.entries()) {
    const count = sorted.length - index
    if (height * count > left) return Math.max(1, left / count)
    left -= height
  }
  return Number.POSITIVE_INFINITY
}
