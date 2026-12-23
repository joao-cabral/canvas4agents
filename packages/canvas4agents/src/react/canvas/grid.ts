// Where each artboard sits on the canvas: columns that line up across the file's rows
// (`layoutRows`), each as wide as its widest artboard, and in each column the artboards stacked in
// row order, each right under the one above it in that column. Rows order the artboards, they are
// not bands: a short artboard next to a tall one has the next row's artboard right under it, not
// under the tall one. One row is the old strip: artboards side by side, `gap` apart.
import { type LayoutItem, layoutRows } from '../../agent/arrange.js'
import { pairsOf } from '../../agent/pairs.js'

export type GridItem = LayoutItem & { readonly width: number; readonly height: number }

export type GridPlace = { readonly left: number; readonly top: number }

/**
 * The world position of each artboard, by id. `rowGap` is the room between an artboard and the
 * one under it, for the header of the one under. An artboard with nothing above it in its column
 * still starts below the row before its row (at least under the shortest artboard of that row),
 * so a later row never reads as part of an earlier one. The two versions of a screen (`pairsOf`)
 * start at the same height, and what is under either is under both: one frame holds them.
 */
export function gridPlaces(
  items: readonly GridItem[],
  gap: number,
  rowGap: number,
): Map<string, GridPlace> {
  const rows = layoutRows(items)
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
  /** The top of each artboard, or of a pair by its first one. */
  const tops = new Map<string, number>()
  for (const row of rows) {
    let shortest = Number.POSITIVE_INFINITY
    const pairs = pairsOf(row.cells.map((cell) => cell.item))
    for (const { item, column } of row.cells) {
      const members = pairs.find((pair) => pair.members.includes(item))?.members ?? [item]
      const cells = row.cells.filter((cell) => members.includes(cell.item))
      const height = Math.max(...members.map((member) => member.height))
      const top =
        tops.get(members[0].id) ??
        Math.max(floor, ...cells.map((cell) => next[cell.column - 1] ?? 0))
      tops.set(members[0].id, top)
      places.set(item.id, { left: lefts[column - 1] ?? 0, top })
      next[column - 1] = top + height + rowGap
      shortest = Math.min(shortest, top + height + rowGap)
    }
    floor = shortest
  }
  return places
}
