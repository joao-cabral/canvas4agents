// Where each artboard sits on the canvas: columns that line up across the file's rows
// (`layoutRows`), each as wide as its widest artboard, and in each column the artboards stacked in
// row order, each right under the one above it in that column. Rows order the artboards, they are
// not bands: a short artboard next to a tall one has the next row's artboard right under it, not
// under the tall one. One row is the old strip: artboards side by side, `gap` apart. The versions
// of a screen are one block in one column (`blocksOf`).
import { type LayoutItem, layoutRows } from '../../agent/arrange.js'
import { isPhone, screensOf } from '../../agent/screens.js'

export type GridItem = LayoutItem & { readonly width: number; readonly height: number }

export type GridPlace = { readonly left: number; readonly top: number }

/** Between the versions of a screen: room for their devices, and for the header of one below. */
const VERSION_GAP = 96
const VERSION_ROW_GAP = 240

/** An artboard, or a screen with all its versions; `id` is its first artboard's. */
export type GridBlock = GridItem & {
  /** Where each artboard is inside the block, by id. */
  readonly inside: ReadonlyMap<string, GridPlace>
}

/** Phones side by side, then the windows, in two columns when there are several. */
function screenBlock(first: GridItem, members: readonly GridItem[]): GridBlock {
  const inside = new Map<string, GridPlace>()
  const phones = members.filter((member) => member.platform && isPhone(member.platform))
  const windows = members.filter((member) => !phones.includes(member))
  let left = 0
  let height = 0
  for (const phone of phones) {
    inside.set(phone.id, { left, top: 0 })
    left += phone.width + VERSION_GAP
    height = Math.max(height, phone.height)
  }
  const across = Math.min(2, windows.length)
  let top = 0
  let right = left - VERSION_GAP
  const columnWidth = Math.max(0, ...windows.map((member) => member.width))
  for (let index = 0; index < windows.length; index += across) {
    const line = windows.slice(index, index + across)
    for (const [at, member] of line.entries()) {
      const x = left + at * (columnWidth + VERSION_GAP)
      inside.set(member.id, { left: x, top })
      right = Math.max(right, x + member.width)
    }
    const bottom = top + Math.max(...line.map((member) => member.height))
    height = Math.max(height, bottom)
    top = bottom + VERSION_ROW_GAP
  }
  return { ...first, width: right, height, inside }
}

/** The artboards as blocks, in order: what the grid and a drag place. */
export function blocksOf(items: readonly GridItem[]): GridBlock[] {
  const screens = screensOf(items)
  return items.flatMap((item): GridBlock[] => {
    const screen = screens.find(({ members }) => members.includes(item))
    if (!screen) return [{ ...item, inside: new Map([[item.id, { left: 0, top: 0 }]]) }]
    if (screen.members[0] !== item) return []
    const { screen: _screen, ...first } = item
    return [screenBlock(first, screen.members)]
  })
}

/**
 * The world position of each artboard, by id. `rowGap` is the room between an artboard and the
 * one under it, for the header of the one under. An artboard with nothing above it in its column
 * still starts below the row before its row (at least under the shortest artboard of that row),
 * so a later row never reads as part of an earlier one.
 */
export function gridPlaces(
  items: readonly GridItem[],
  gap: number,
  rowGap: number,
): Map<string, GridPlace> {
  const rows = layoutRows(blocksOf(items))
  const widths: number[] = []
  for (const row of rows) {
    for (const { item, column } of row.cells) {
      widths[column - 1] = Math.max(widths[column - 1] ?? 0, item.width)
    }
  }
  const lefts: number[] = []
  let left = 0
  for (let index = 0; index < widths.length; index++) {
    lefts[index] = left
    // A column no artboard uses (a row anchored further right) takes no room.
    if (widths[index]) left += (widths[index] as number) + gap
  }
  const places = new Map<string, GridPlace>()
  /** Where the next artboard of each column may start: under its last one. */
  const next: number[] = []
  let floor = 0
  for (const row of rows) {
    let shortest = Number.POSITIVE_INFINITY
    for (const { item, column } of row.cells) {
      const top = Math.max(next[column - 1] ?? 0, floor)
      for (const [id, at] of item.inside) {
        places.set(id, { left: (lefts[column - 1] ?? 0) + at.left, top: top + at.top })
      }
      next[column - 1] = top + item.height + rowGap
      shortest = Math.min(shortest, top + item.height + rowGap)
    }
    floor = shortest
  }
  return places
}
