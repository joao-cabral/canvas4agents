// Where an artboard dragged by its name lands on the grid (`grid.ts`: aligned columns, each a
// stack of artboards in row order), as the moves `canvas_arrange` takes, and the bar that shows
// it. In a column, the pointer is over an artboard or in the gap above or under one:
// - the gap under an artboard (or its bottom edge) is `below` it: the row under its row, in its
//   column (a new row there when that place is taken), with a bar right under it;
// - the gap over an artboard (or its top edge) is above it: `below` the artboard over it in the
//   row before, or into the row before at that column when that place is empty (an empty cell
//   takes no room in a stack: it is reached from the artboards around it), or a new first row;
// - the middle of an artboard is `before` or `after` it in its row (by its half), with a bar
//   beside it along its height; left or right of the grid, before the first or after the last
//   artboard of the row whose artboard there is nearest the pointer.
// Pure: the canvas gives the layout and the pointer in world px.
import {
  ArrangeError,
  type ArrangeMove,
  arrange,
  type LayoutRow,
  layoutRows,
  layoutVersion,
} from '../../agent/arrange.js'
import { blocksOf, type GridItem, type GridPlace } from './grid.js'

/** A bar in world px (`axis: 'y'` is vertical). */
export type DropIndicator = { kind: 'line'; axis: 'x' | 'y'; x: number; y: number; length: number }

export type DropTarget = {
  /** What to send (`canvas_arrange`'s moves), in order. */
  moves: ArrangeMove[]
  indicator: DropIndicator
}

export type DropInput = {
  /** The artboards in the file's order, with their size. */
  items: readonly GridItem[]
  /** Where each one is (`gridPlaces`). */
  places: ReadonlyMap<string, GridPlace>
  /** The artboard being dragged. */
  dragged: string
  /** The pointer, in world px. */
  point: { x: number; y: number }
  gap: number
  rowGap: number
  /** The canvas zoom: edges and offsets are in screen px. */
  zoom: number
}

/** How close to an artboard's top or bottom (screen px) the drop goes above or below it. */
const EDGE = 40
/** How far the bar under an artboard sits (screen px). */
const BELOW_OFFSET = 14
/** How far the bar over an artboard sits, above its header (screen px). */
const ABOVE_OFFSET = 44

type Cell = {
  id: string
  row: number
  column: number
  left: number
  top: number
  width: number
  height: number
}

type Row = { cells: Cell[]; name?: string }

/**
 * Where `dragged` would go with the pointer at `point`, or `undefined` when there is nowhere new
 * (over itself, or a place that leaves the layout as it is).
 */
export function dropTarget(input: DropInput): DropTarget | undefined {
  const { items, places, point, gap, rowGap, zoom } = input
  // The versions of a screen are dragged, and dropped on, as one block.
  const blocks = blocksOf(items)
  const dragged = blocks.find((block) => block.inside.has(input.dragged))?.id ?? input.dragged
  const rows: Row[] = layoutRows(blocks).map((row: LayoutRow<GridItem>, index) => {
    const cells = row.cells.map(({ item, column }) => {
      const first = places.get(item.id) ?? { left: 0, top: 0 }
      const at = blocks.find((block) => block.id === item.id)?.inside.get(item.id)
      const place = { left: first.left - (at?.left ?? 0), top: first.top - (at?.top ?? 0) }
      return { id: item.id, row: index, column, ...place, width: item.width, height: item.height }
    })
    return { cells, ...(row.name === undefined ? {} : { name: row.name }) }
  })
  if (!rows.length) return undefined
  const columns = new Map<number, { left: number; width: number; stack: Cell[] }>()
  for (const cell of rows.flatMap((row) => row.cells)) {
    const known = columns.get(cell.column)
    columns.set(cell.column, {
      left: known ? Math.min(known.left, cell.left) : cell.left,
      width: Math.max(known?.width ?? 0, cell.width),
      stack: [...(known?.stack ?? []), cell],
    })
  }
  const ordered = [...columns.entries()].sort((a, b) => a[0] - b[0])
  const first = ordered[0] as [number, { left: number }]
  const column = ordered.find(
    ([, box]) => point.x >= box.left - gap / 2 && point.x < box.left + box.width + gap / 2,
  )?.[0]
  const side: 'left' | 'right' | undefined =
    column !== undefined ? undefined : point.x < first[1].left ? 'left' : 'right'
  const edge = (height: number) => Math.min(height / 4, EDGE / zoom)
  const at = (row: Row | undefined, wanted: number) =>
    row?.cells.find((cell) => cell.column === wanted)
  const newRowName = () => {
    const taken = new Set(rows.map((row) => row.name?.toLowerCase()))
    let number = rows.length + 1
    while (taken.has(`row ${number}`)) number++
    return `Row ${number}`
  }
  const move = (place: Omit<Extract<ArrangeMove, { op: 'move' }>, 'op' | 'artboards'>) =>
    ({ op: 'move', artboards: [dragged], ...place }) as ArrangeMove
  /** How far the pointer is from a cell, up or down (0 inside its height). */
  const distance = (cell: Cell) => Math.max(0, cell.top - point.y, point.y - cell.top - cell.height)

  const before = (cell: Cell): DropTarget => ({
    moves: [move({ before: cell.id })],
    indicator: {
      kind: 'line',
      axis: 'y',
      x: cell.left - gap / 2,
      y: cell.top,
      length: cell.height,
    },
  })
  const after = (cell: Cell): DropTarget => ({
    moves: [move({ after: cell.id })],
    indicator: {
      kind: 'line',
      axis: 'y',
      x: cell.left + cell.width + gap / 2,
      y: cell.top,
      length: cell.height,
    },
  })
  const below = (cell: Cell): DropTarget => ({
    moves: [move({ below: cell.id })],
    indicator: {
      kind: 'line',
      axis: 'x',
      x: cell.left,
      y: cell.top + cell.height + Math.min(BELOW_OFFSET / zoom, rowGap / 4),
      length: cell.width,
    },
  })
  const above = (cell: Cell): DropTarget => {
    const indicator: DropIndicator = {
      kind: 'line',
      axis: 'x',
      x: cell.left,
      y: cell.top - Math.min(ABOVE_OFFSET / zoom, rowGap / 2),
      length: cell.width,
    }
    if (cell.row === 0) {
      const name = newRowName()
      return {
        moves: [move({ row: name, column: cell.column }), { op: 'moveRow', row: name, to: 1 }],
        indicator,
      }
    }
    const over = at(rows[cell.row - 1], cell.column)
    return {
      moves: [over ? move({ below: over.id }) : move({ row: cell.row, column: cell.column })],
      indicator,
    }
  }

  const pick = (): DropTarget | undefined => {
    if (side) {
      // The row whose first (or last) artboard is nearest the pointer, up or down.
      const ends = rows.map((row) => (side === 'left' ? row.cells[0] : row.cells.at(-1)) as Cell)
      const near = ends.reduce((best, cell) => (distance(cell) < distance(best) ? cell : best))
      return side === 'left' ? before(near) : after(near)
    }
    const stack = (columns.get(column as number) as { stack: Cell[] }).stack
    const cell = stack.find((entry) => distance(entry) === 0)
    if (cell) {
      if (cell.id === dragged) return undefined
      if (point.y > cell.top + cell.height - edge(cell.height)) return below(cell)
      if (point.y < cell.top + edge(cell.height)) return above(cell)
      return point.x < cell.left + cell.width / 2 ? before(cell) : after(cell)
    }
    // In the column's gaps (over its first artboard, under its last, or between two): under the
    // artboard above, or over the one below, whichever is nearer (the bar over one sits above
    // its header, so "under" takes more of the gap).
    const up = [...stack].reverse().find((entry) => entry.top + entry.height < point.y)
    const down = stack.find((entry) => entry.top > point.y)
    const nearUp = !down || (up && point.y - up.top - up.height < (down.top - point.y) / 2)
    if (up && nearUp) return up.id === dragged ? undefined : below(up)
    if (down) return down.id === dragged ? undefined : above(down)
    return undefined
  }

  const target = pick()
  if (!target) return undefined
  try {
    const moved = arrange(items, target.moves)
    if (layoutVersion(moved) === layoutVersion(items)) return undefined
  } catch (error) {
    if (error instanceof ArrangeError) return undefined
    throw error
  }
  return target
}
