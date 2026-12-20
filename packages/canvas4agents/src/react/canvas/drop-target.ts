// Where an artboard dragged by its name lands on the grid of rows and columns (`grid.ts`), as the
// moves `canvas_arrange` takes, and the indicator that shows it: a bar between two artboards of a
// row, a bar under or over an artboard (the row below or above, same column), or a box in an
// empty cell. Pure: the canvas gives the layout and the pointer in world px.
import {
  ArrangeError,
  type ArrangeMove,
  arrange,
  type LayoutRow,
  layoutRows,
  layoutVersion,
} from '../../agent/arrange.js'
import type { GridItem, GridPlace } from './grid.js'

/** A bar (`axis: 'y'` is vertical) or a box, in world px. */
export type DropIndicator =
  | { kind: 'line'; axis: 'x' | 'y'; x: number; y: number; length: number }
  | { kind: 'box'; x: number; y: number; width: number; height: number }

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

type Row = { top: number; bottom: number; cells: Cell[]; name?: string }

/**
 * Where `dragged` would go with the pointer at `point`, or `undefined` when there is nowhere new
 * (over itself, or a place that leaves the layout as it is).
 */
export function dropTarget(input: DropInput): DropTarget | undefined {
  const { items, places, dragged, point, gap, rowGap, zoom } = input
  const sizes = new Map(items.map((item) => [item.id, item]))
  const rows: Row[] = layoutRows(items).map((row: LayoutRow<GridItem>, index) => {
    const cells = row.cells.map(({ item, column }) => {
      const place = places.get(item.id) ?? { left: 0, top: 0 }
      return { id: item.id, row: index, column, ...place, width: item.width, height: item.height }
    })
    const top = Math.min(...cells.map((cell) => cell.top))
    const bottom = Math.max(...cells.map((cell) => cell.top + cell.height))
    return { top, bottom, cells, ...(row.name === undefined ? {} : { name: row.name }) }
  })
  if (!rows.length) return undefined
  const columns = new Map<number, { left: number; width: number }>()
  for (const cell of rows.flatMap((row) => row.cells)) {
    const known = columns.get(cell.column)
    columns.set(cell.column, {
      left: known ? Math.min(known.left, cell.left) : cell.left,
      width: Math.max(known?.width ?? 0, cell.width),
    })
  }
  const ordered = [...columns.entries()].sort((a, b) => a[0] - b[0])
  const first = ordered[0] as [number, { left: number; width: number }]
  const last = ordered.at(-1) as [number, { left: number; width: number }]
  const column = ordered.find(
    ([, box]) => point.x >= box.left - gap / 2 && point.x < box.left + box.width + gap / 2,
  )?.[0]
  const side: 'left' | 'right' | undefined =
    column !== undefined ? undefined : point.x < first[1].left ? 'left' : 'right'
  const own = sizes.get(dragged)
  const ghost = { width: own?.width ?? 0, height: own?.height ?? 0 }
  const edge = (height: number) => Math.min(height / 4, EDGE / zoom)
  const at = (row: Row | undefined, wanted: number | undefined) =>
    wanted === undefined ? undefined : row?.cells.find((cell) => cell.column === wanted)
  const newRowName = () => {
    const taken = new Set(rows.map((row) => row.name?.toLowerCase()))
    let number = rows.length + 1
    while (taken.has(`row ${number}`)) number++
    return `Row ${number}`
  }
  const move = (place: Omit<Extract<ArrangeMove, { op: 'move' }>, 'op' | 'artboards'>) =>
    ({ op: 'move', artboards: [dragged], ...place }) as ArrangeMove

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
  const into = (index: number, wanted: number): DropTarget => {
    const row = rows[index] as Row
    const box = columns.get(wanted) as { left: number; width: number }
    return {
      moves: [move({ row: index + 1, column: wanted })],
      indicator: {
        kind: 'box',
        x: box.left,
        y: row.top,
        width: box.width,
        height: Math.min(row.bottom - row.top, ghost.height || row.bottom - row.top),
      },
    }
  }
  const newRow = (wanted: number): DropTarget => {
    const left = columns.get(wanted)?.left ?? 0
    return {
      moves: [move({ row: newRowName(), column: wanted })],
      indicator: {
        kind: 'box',
        x: left,
        y: (rows.at(-1) as Row).bottom + rowGap,
        width: ghost.width,
        height: ghost.height,
      },
    }
  }

  const pick = (): DropTarget | undefined => {
    const band = rows.findIndex((row) => point.y >= row.top && point.y <= row.bottom)
    if (band >= 0) {
      const row = rows[band] as Row
      if (side === 'left') return before(row.cells[0] as Cell)
      if (side === 'right') return after(row.cells.at(-1) as Cell)
      const cell = at(row, column)
      if (!cell) return into(band, column as number)
      if (cell.id === dragged) return undefined
      if (point.y > cell.top + cell.height - edge(cell.height)) return below(cell)
      if (point.y < cell.top + edge(cell.height)) return above(cell)
      return point.x < cell.left + cell.width / 2 ? before(cell) : after(cell)
    }
    // Between two rows (or over the first, under the last): under the artboard above, or over the
    // one below, whichever is nearer.
    const next = rows.findIndex((row) => point.y < row.top)
    const upper = next < 0 ? rows.length - 1 : next - 1
    const lower = next < 0 ? undefined : next
    const wanted = column ?? (side === 'left' ? first[0] : last[0])
    const up = at(rows[upper], wanted)
    const down = lower === undefined ? undefined : at(rows[lower], wanted)
    const nearUp = !down || (up && point.y - up.top - up.height < (down.top - point.y) / 2)
    if (up && nearUp) return up.id === dragged ? undefined : below(up)
    if (down) return down.id === dragged ? undefined : above(down)
    if (lower === undefined) return newRow(wanted)
    const upRow = rows[upper]
    const downRow = rows[lower] as Row
    return upRow && point.y - upRow.bottom < downRow.top - point.y
      ? into(upper, wanted)
      : into(lower, wanted)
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
