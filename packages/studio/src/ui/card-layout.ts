// Where the inline card's artboards go: a piece of the canvas, every artboard at one scale in a
// row, as the Studio shows them. Pure (no DOM) so the rules are tested on their own.

export type CardBoard = {
  id: string
  /** Page width in px. */
  width: number
  /** Page height in px, as measured; unknown until the page has drawn. */
  height?: number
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

/** A page's height before it has drawn: a phone is long, a wide page about a screen. */
export function guessHeight(width: number): number {
  return width <= 600 ? Math.round(width * 1.8) : 900
}

/**
 * The card's layout. The scale is shared, as on the canvas, and chosen so the focused artboard
 * (else the first) is legible: {@link CARD_FOCUS_WIDTH} wide, or the card's width (less a peek
 * of the next one, {@link CARD_PEEK}); when every artboard fits the card at a larger scale, that
 * one, up to 1.2 times as large. An artboard that would be smaller than
 * {@link CARD_MIN_WIDTH} × {@link CARD_MIN_HEIGHT} at it is scaled up to that (only these
 * outliers differ). A page taller than the room below the names is cropped there, not shrunk.
 */
export function cardLayout(boards: readonly CardBoard[], options: CardLayoutOptions): CardLayout {
  const room = Math.max(1, options.height - CARD_TOP - 8)
  const inner = Math.max(1, options.width - 2 * CARD_PAD)
  if (!boards.length) return { scale: 1, items: [], contentWidth: options.width, scrollLeft: 0 }
  const focus = boards.find((board) => board.id === options.focus) ?? boards[0]
  const focusWidth = Math.max(1, focus?.width ?? 1)
  // With others to the side, some of the next one shows: the row reads as one that scrolls.
  const beside = boards.length > 1 ? inner * CARD_PEEK : inner
  const legible = Math.min(CARD_FOCUS_WIDTH, beside) / focusWidth
  const total = boards.reduce((sum, board) => sum + Math.max(1, board.width), 0)
  const fitAll = (inner - CARD_GAP * (boards.length - 1)) / total
  // Fitting every artboard may grow them a little, not much: past that, one or two artboards
  // would fill the card with their top and no longer read as a piece of the canvas.
  const scale = Math.min(CARD_MAX_SCALE, Math.max(legible, Math.min(fitAll, legible * 1.2)))

  let x = CARD_PAD
  const items = boards.map((board): CardItem => {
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
    const item = {
      id: board.id,
      x,
      y: CARD_TOP,
      width: Math.round(width * at),
      // A very low page keeps a box you can see and click (its ground fills the rest).
      height: Math.round(Math.min(Math.max(full, CARD_MIN_HEIGHT), room)),
      scale: at,
      cropped: full > room + 0.5,
    }
    x += item.width + CARD_GAP
    return item
  })
  const contentWidth = Math.max(options.width, x - CARD_GAP + CARD_PAD)
  // One artboard narrower than the card: in the middle, as the canvas fits one.
  if (items.length === 1 && items[0] && contentWidth === options.width) {
    items[0].x = Math.round((options.width - items[0].width) / 2)
  }
  const target = items.find((item) => item.id === focus?.id)
  const scrollLeft = target
    ? Math.max(0, Math.min(contentWidth - options.width, target.x - CARD_PAD))
    : 0
  return { scale, items, contentWidth, scrollLeft }
}
