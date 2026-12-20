// Where each artboard sits on the canvas: the file's rows top to bottom (`layoutRows`), and
// columns that line up across rows, each as wide as its widest artboard. One row is the old
// strip: artboards side by side, `gap` apart.
import { type LayoutItem, layoutRows } from '../../agent/arrange.js'

export type GridItem = LayoutItem & { readonly width: number; readonly height: number }

export type GridPlace = { readonly left: number; readonly top: number }

/** The world position of each artboard, by id. `rowGap` leaves room for the headers of a row. */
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
  let top = 0
  for (const row of rows) {
    let height = 0
    for (const { item, column } of row.cells) {
      places.set(item.id, { left: lefts[column - 1] ?? 0, top })
      height = Math.max(height, item.height)
    }
    top += height + rowGap
  }
  return places
}
