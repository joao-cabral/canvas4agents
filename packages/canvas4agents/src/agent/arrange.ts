// The layout of a canvas file: its artboards in rows, top to bottom, and columns that line up
// across rows, so an artboard can sit right below another one. Rows and columns are layout only:
// `group` still says which artboards are proposals of the same thing ("Keep this").
//
// The file keeps one ordered list. An artboard's `row` names its row (none: the unnamed row);
// rows go in the order their first artboard appears, and an artboard's column is the one after
// the previous artboard of its row, or its `column` when that is further right. So a manifest
// without rows is one row, as before, and `column` anchors an artboard under another one even
// when the row has fewer artboards.

import { type Platform, type ScreenItem, screenOf, screensOf } from './screens.js'
import { contentVersion } from './version.js'

/** What the layout needs of an artboard. `column` is 1-based: the leftmost column is 1. */
export interface LayoutItem {
  readonly id: string
  readonly row?: string
  readonly column?: number
  /**
   * The versions of a screen (`screensOf`) are one block: they share a column and move together.
   */
  readonly platform?: Platform
  readonly screen?: string
}

/** One row of the layout, top to bottom. */
export interface LayoutRow<T extends LayoutItem = LayoutItem> {
  /** 1-based, from the top. */
  readonly number: number
  /** Its name; absent for the unnamed row (artboards without `row`). */
  readonly name?: string
  /** Its artboards, left to right, with their column (1-based). */
  readonly cells: readonly { readonly item: T; readonly column: number }[]
}

/** A row by its name (any case) or its number from the top (1-based, also as a string). */
export type RowRef = string | number

/**
 * Where artboards go, one of: `below` an artboard (the row under its row, in its column; a new
 * row right under it when that place is taken), `before` or `after` an artboard (in its row), or
 * into a `row` (an existing one, or a new one at the bottom when no row has that name), at the
 * end or at `column`.
 */
export interface ArrangePlace {
  readonly below?: string
  readonly before?: string
  readonly after?: string
  readonly row?: RowRef
  /** With `row`: the column (1-based); artboards in its way move one column right. */
  readonly column?: number
}

export type ArrangeMove =
  | ({ readonly op: 'move'; readonly artboards: readonly string[] } & ArrangePlace)
  | {
      readonly op: 'moveRow'
      readonly row: RowRef
      readonly before?: RowRef
      readonly after?: RowRef
      /** The row's new number from the top (1-based). */
      readonly to?: number
    }
  | { readonly op: 'renameRow'; readonly row: RowRef; readonly name: string }

export const ARRANGE_OPS = ['move', 'moveRow', 'renameRow'] as const

/** Longest row name. */
export const ROW_NAME_LIMIT = 100
/** Highest column an artboard can be anchored to. */
export const COLUMN_LIMIT = 100

/** A move the layout cannot make (an unknown artboard or row): the message says what to fix. */
export class ArrangeError extends Error {
  override readonly name = 'ArrangeError'
}

const rowKey = (name: string | undefined) => (name === undefined ? '' : `=${name.toLowerCase()}`)

/** The rows of a list of artboards, with the column of each. */
export function layoutRows<T extends LayoutItem>(items: readonly T[]): LayoutRow<T>[] {
  const rows = new Map<string, { name?: string; items: T[] }>()
  for (const item of items) {
    const name = cleanRow(item.row)
    const key = rowKey(name)
    let row = rows.get(key)
    if (!row) {
      row = name === undefined ? { items: [] } : { name, items: [] }
      rows.set(key, row)
    }
    row.items.push(item)
  }
  return [...rows.values()].map((row, index) => {
    const columns = columnsOf(row)
    const cells = row.items.map((item, at) => ({ item, column: columns[at] as number }))
    return { number: index + 1, ...(row.name === undefined ? {} : { name: row.name }), cells }
  })
}

/** A short hash of the layout (order, rows and columns): it changes whenever the layout does. */
export function layoutVersion(items: readonly LayoutItem[]): string {
  return contentVersion(
    JSON.stringify(
      layoutRows(items).map((row) => [
        row.name ?? null,
        row.cells.map((cell) => [cell.item.id, cell.column]),
      ]),
    ),
  )
}

/** A row name as kept: trimmed, at most {@link ROW_NAME_LIMIT} characters; none when empty. */
export function cleanRow(row: unknown): string | undefined {
  if (typeof row !== 'string') return undefined
  const name = row.trim().slice(0, ROW_NAME_LIMIT).trim()
  return name || undefined
}

/** Whether `column` is a column an artboard can be anchored to. */
export function validColumn(column: unknown): column is number {
  return (
    typeof column === 'number' && Number.isInteger(column) && column >= 1 && column <= COLUMN_LIMIT
  )
}

type Row<T> = { name?: string; items: T[] }

/**
 * The list after `moves`, in order; the input is not changed. Throws an {@link ArrangeError}
 * when a move names an artboard or row the layout does not have, or cannot be made: then no move
 * counts. Rows left empty go away. The versions of a screen move together.
 */
export function arrange<T extends LayoutItem>(
  items: readonly T[],
  moves: readonly ArrangeMove[],
): T[] {
  const rows: Row<T>[] = layoutRows(items).map((row) => ({
    ...(row.name === undefined ? {} : { name: row.name }),
    items: row.cells.map((cell) => cell.item),
  }))
  const known = new Set(items.map((item) => item.id))
  for (const [index, move] of moves.entries()) {
    const at = moves.length > 1 ? `Move ${index + 1}: ` : ''
    try {
      if (move.op === 'move') moveArtboards(rows, known, withScreens(items, move))
      else if (move.op === 'moveRow') moveRow(rows, move)
      else if (move.op === 'renameRow') renameRow(rows, move)
      else
        throw new ArrangeError(
          `Unknown op ${JSON.stringify((move as { op?: unknown }).op)}: use ${ARRANGE_OPS.join(', ')}.`,
        )
    } catch (error) {
      if (error instanceof ArrangeError && at) throw new ArrangeError(at + error.message)
      throw error
    }
  }
  keepScreensTogether(rows)
  return rows.flatMap((row) =>
    row.items.map((item) => {
      const { row: _row, ...rest } = item as T & { row?: string }
      return (row.name === undefined ? rest : { ...rest, row: row.name }) as T
    }),
  )
}

/** A move with the other versions of each artboard it names, and a place that splits no screen. */
function withScreens<T extends LayoutItem>(
  items: readonly T[],
  move: Extract<ArrangeMove, { op: 'move' }>,
): Extract<ArrangeMove, { op: 'move' }> {
  if (!Array.isArray(move.artboards) || !screensOf(items).length) return move
  const ref = move.below ?? move.before ?? move.after
  const versions = (id: string) => screenOf(items, id)?.members.map((member) => member.id) ?? [id]
  const ids: string[] = []
  for (const id of move.artboards) {
    const all = versions(id)
    // Next to another version of its own screen, it changes places within it.
    const alone = ref !== undefined && ref !== id && all.includes(ref)
    for (const each of alone
      ? [id]
      : all.filter((other) => !move.artboards.includes(other) || other === id)) {
      if (!ids.includes(each)) ids.push(each)
    }
  }
  // An artboard named twice is still an error.
  const repeated = move.artboards.filter((id, at) => move.artboards.indexOf(id) !== at)
  const moved = { ...move, artboards: [...ids, ...repeated] }
  if (ref === undefined) return moved
  const all = versions(ref)
  if (all.some((id) => ids.includes(id))) return moved
  return {
    ...moved,
    ...(move.before !== undefined ? { before: all[0] as string } : {}),
    ...(move.after !== undefined ? { after: all.at(-1) as string } : {}),
  }
}

/** Puts the versions of each screen right after its first one. */
function keepScreensTogether<T extends LayoutItem>(rows: Row<T>[]): void {
  for (const { members } of screensOf<T & ScreenItem>(rows.flatMap((row) => row.items))) {
    const [first, ...others] = members as [T, ...T[]]
    for (const row of rows) {
      row.items = row.items.filter((item) => !others.some((other) => other.id === item.id))
    }
    const row = rows.find((entry) => entry.items.some((item) => item.id === first.id)) as Row<T>
    const at = row.items.findIndex((item) => item.id === first.id)
    row.items.splice(at + 1, 0, ...others.map((other) => anchored(other)))
  }
  for (let index = rows.length - 1; index >= 0; index--) {
    if (!rows[index]?.items.length) rows.splice(index, 1)
  }
}

/**
 * Moves that bring `current` back to the layout of `previous` (the same artboards), such as the
 * undo of a move: the artboard put back next to its old neighbors, into its old row and column,
 * or, failing those, every artboard placed again row by row. Each candidate is checked with
 * {@link arrange}; `undefined` when none gives `previous` (a row without a name that is gone: no
 * move makes one).
 */
export function restoreMoves<T extends LayoutItem>(
  current: readonly T[],
  previous: readonly T[],
): ArrangeMove[] | undefined {
  const target = layoutVersion(previous)
  if (layoutVersion(current) === target) return []
  const before = layoutRows(previous)
  const after = layoutRows(current)
  const rowOf = (rows: readonly LayoutRow<T>[], id: string) =>
    rows.findIndex((row) => row.cells.some((cell) => cell.item.id === id))
  // The artboards whose row, column or left neighbor changed.
  const moved = previous
    .map((item) => item.id)
    .filter((id) => {
      const was = before[rowOf(before, id)]
      const is = after[rowOf(after, id)]
      const at = (row: LayoutRow<T> | undefined) => {
        const index = row?.cells.findIndex((cell) => cell.item.id === id) ?? -1
        const cell = row?.cells[index]
        return `${row?.name ?? ''}|${cell?.column}|${row?.cells[index - 1]?.item.id ?? ''}`
      }
      return at(was) !== at(is)
    })
  const candidates: ArrangeMove[][] = []
  // One of them moved; the others only shifted with it (a column freed or taken).
  for (const id of moved) {
    const index = rowOf(before, id)
    const row = before[index] as LayoutRow<T>
    const at = row.cells.findIndex((cell) => cell.item.id === id)
    const column = (row.cells[at] as { column: number }).column
    const left = row.cells[at - 1]?.item.id
    const right = row.cells[at + 1]?.item.id
    const place = (where: ArrangePlace): ArrangeMove => ({ op: 'move', artboards: [id], ...where })
    if (left) candidates.push([place({ after: left })])
    if (right) candidates.push([place({ before: right })])
    const mate = row.cells.find((cell) => cell.item.id !== id)?.item.id
    const number = mate ? rowOf(after, mate) + 1 : 0
    if (number) candidates.push([place({ row: number, column })])
    if (row.name !== undefined) {
      candidates.push([place({ row: row.name, column })])
      candidates.push([
        place({ row: row.name, column }),
        { op: 'moveRow', row: row.name, to: index + 1 },
      ])
    }
    const above = before[index - 1]?.cells.find((cell) => cell.column === column)?.item.id
    if (above) {
      candidates.push([place({ below: above })])
      if (row.name !== undefined) {
        candidates.push([
          place({ below: above }),
          { op: 'renameRow', row: index + 1, name: row.name },
        ])
      }
    }
  }
  candidates.push(rebuild(before, current))
  for (const moves of candidates) {
    try {
      if (layoutVersion(arrange(current, moves)) === target) return moves
    } catch (error) {
      if (!(error instanceof ArrangeError)) throw error
    }
  }
  return undefined
}

/**
 * Every artboard placed again, row by row, into new rows with names no row has, which then get
 * their own names. Never gives a row without a name.
 */
function rebuild<T extends LayoutItem>(
  rows: readonly LayoutRow<T>[],
  items: readonly T[],
): ArrangeMove[] {
  const taken = new Set(rows.map((row) => row.name?.toLowerCase()))
  let seed = 1
  const temporary = rows.map(() => {
    while (taken.has(`↺ ${seed}`)) seed++
    taken.add(`↺ ${seed}`)
    return `↺ ${seed}`
  })
  const moves: ArrangeMove[] = rows.flatMap((row, index) =>
    row.cells.flatMap((cell, at): ArrangeMove[] => {
      // A screen goes in one move, its versions named in their old order.
      const versions = screenOf(items, cell.item.id)?.members.map((member) => member.id) ?? []
      const together = row.cells.filter((other) => versions.includes(other.item.id))
      if (at > 0 && together.length && together[0] !== cell) return []
      return [
        {
          op: 'move',
          artboards: together.length ? together.map((other) => other.item.id) : [cell.item.id],
          row: temporary[index] as string,
          column: cell.column,
        },
      ]
    }),
  )
  rows.forEach((row, index) => {
    if (row.name !== undefined) moves.push({ op: 'renameRow', row: index + 1, name: row.name })
  })
  return moves
}

/** The rows as a short list for an error: `1 (unnamed), 2 "Cover"`. */
function rowList(rows: readonly Row<unknown>[]): string {
  return rows
    .map(
      (row, index) =>
        `${index + 1} ${row.name === undefined ? '(unnamed)' : JSON.stringify(row.name)}`,
    )
    .join(', ')
}

/** The row a ref names, or undefined for a name no row has. */
function findRow<T>(rows: readonly Row<T>[], ref: RowRef): Row<T> | undefined {
  const number = typeof ref === 'number' ? ref : /^\s*\d+\s*$/.test(ref) ? Number(ref) : undefined
  if (number !== undefined) {
    const row = rows[number - 1]
    if (!row || !Number.isInteger(number)) {
      throw new ArrangeError(`There is no row ${ref}: the rows are ${rowList(rows)}.`)
    }
    return row
  }
  const name = cleanRow(ref)
  if (name === undefined) throw new ArrangeError('A row name cannot be empty.')
  return rows.find((row) => row.name !== undefined && row.name.toLowerCase() === name.toLowerCase())
}

function existingRow<T>(rows: readonly Row<T>[], ref: RowRef): Row<T> {
  const row = findRow(rows, ref)
  if (!row)
    throw new ArrangeError(`There is no row ${JSON.stringify(ref)}: the rows are ${rowList(rows)}.`)
  return row
}

/** "Row 2", "Row 3"…: the first such name no row has. */
function newRowName(rows: readonly Row<unknown>[]): string {
  const taken = new Set(rows.map((row) => row.name?.toLowerCase()))
  let number = 2
  while (taken.has(`row ${number}`)) number++
  return `Row ${number}`
}

/** The column of each artboard of a row: one for all the versions of a screen. */
function columnsOf<T extends LayoutItem>(row: Row<T>): number[] {
  const screens = screensOf<T & ScreenItem>(row.items)
  let previous = 0
  let last: unknown
  return row.items.map((item) => {
    const screen = screens.find(({ members }) => members.some((member) => member.id === item.id))
    if (screen && screen === last) return previous
    last = screen
    previous = Math.max(validColumn(item.column) ? item.column : 1, previous + 1)
    return previous
  })
}

/** `item` without an anchor, or anchored to `column` (none for column 1: it is the leftmost). */
function anchored<T extends LayoutItem>(item: T, column?: number): T {
  const { column: _column, ...rest } = item as T & { column?: number }
  return (column !== undefined && column > 1 ? { ...rest, column } : rest) as T
}

function moveArtboards<T extends LayoutItem>(
  rows: Row<T>[],
  known: ReadonlySet<string>,
  move: Extract<ArrangeMove, { op: 'move' }>,
): void {
  const ids = Array.isArray(move.artboards) ? move.artboards : []
  if (!ids.length) throw new ArrangeError('Name the artboards to move in `artboards`.')
  const unknown = ids.filter((id) => !known.has(id))
  if (unknown.length) {
    throw new ArrangeError(
      `No artboard ${unknown.map((id) => JSON.stringify(id)).join(', ')} in this file. The artboards are: ${[...known].join(', ')}.`,
    )
  }
  if (new Set(ids).size !== ids.length)
    throw new ArrangeError('An artboard is named twice in `artboards`.')
  const places = (['below', 'before', 'after', 'row'] as const).filter(
    (key) => move[key] !== undefined,
  )
  if (places.length !== 1) {
    throw new ArrangeError('Give one place: `below`, `before` or `after` an artboard, or a `row`.')
  }
  if (move.column !== undefined && move.row === undefined) {
    throw new ArrangeError(
      '`column` goes with `row`; `below`, `before` and `after` find the column themselves.',
    )
  }
  if (move.column !== undefined && !validColumn(move.column)) {
    throw new ArrangeError(
      `The column ${JSON.stringify(move.column)} is not a whole number from 1 to ${COLUMN_LIMIT}.`,
    )
  }
  const ref = move.below ?? move.before ?? move.after
  if (ref !== undefined) {
    if (!known.has(ref)) {
      throw new ArrangeError(
        `No artboard ${JSON.stringify(ref)} in this file. The artboards are: ${[...known].join(', ')}.`,
      )
    }
    if (ids.includes(ref)) throw new ArrangeError(`"${ref}" cannot be placed relative to itself.`)
  }
  // A row named by `row` is found before the artboards leave theirs (its number is as listed).
  const named = move.row !== undefined ? findRow(rows, move.row) : undefined

  const moving: T[] = []
  for (const id of ids) {
    for (const row of rows) {
      const index = row.items.findIndex((item) => item.id === id)
      if (index < 0) continue
      moving.push(row.items[index] as T)
      row.items.splice(index, 1)
    }
  }

  if (move.row !== undefined) {
    let row = named
    if (!row) {
      row = { name: cleanRow(move.row) as string, items: [] }
      rows.push(row)
    }
    insertAtColumn(row, moving, move.column)
  } else if (move.below !== undefined) {
    const above = rows.find((row) => row.items.some((item) => item.id === move.below)) as Row<T>
    const index = rows.indexOf(above)
    const column = columnsOf(above)[
      above.items.findIndex((item) => item.id === move.below)
    ] as number
    let target = rows[index + 1]
    if (!target || columnsOf(target).includes(column)) {
      target = { name: newRowName(rows), items: [] }
      rows.splice(index + 1, 0, target)
    }
    insertAtColumn(target, moving, column)
  } else {
    const before = move.before !== undefined
    const refId = (move.before ?? move.after) as string
    const row = rows.find((entry) => entry.items.some((item) => item.id === refId)) as Row<T>
    const index = row.items.findIndex((item) => item.id === refId)
    const refItem = row.items[index] as T
    const placed = moving.map((item, at) =>
      anchored(
        item,
        before && at === 0 && validColumn(refItem.column) ? refItem.column : undefined,
      ),
    )
    row.items.splice(before ? index : index + 1, 0, ...placed)
  }
  for (let index = rows.length - 1; index >= 0; index--) {
    if (!rows[index]?.items.length) rows.splice(index, 1)
  }
}

/** Puts `items` in `row` from `column` on (the first anchored there), or at its end. */
function insertAtColumn<T extends LayoutItem>(
  row: Row<T>,
  items: readonly T[],
  column?: number,
): void {
  if (column === undefined) {
    row.items.push(...items.map((item) => anchored(item)))
    return
  }
  const columns = columnsOf(row)
  let index = columns.findIndex((value) => value >= column)
  if (index < 0) index = row.items.length
  row.items.splice(
    index,
    0,
    ...items.map((item, at) => anchored(item, at === 0 ? column : undefined)),
  )
}

function moveRow<T>(rows: Row<T>[], move: Extract<ArrangeMove, { op: 'moveRow' }>): void {
  const row = existingRow(rows, move.row)
  const places = (['before', 'after', 'to'] as const).filter((key) => move[key] !== undefined)
  if (places.length !== 1)
    throw new ArrangeError('Give one place for the row: `before` or `after` a row, or `to`.')
  if (move.to !== undefined) {
    if (!Number.isInteger(move.to) || move.to < 1 || move.to > rows.length) {
      throw new ArrangeError(`\`to\` must be a row number from 1 to ${rows.length}.`)
    }
    rows.splice(rows.indexOf(row), 1)
    rows.splice(move.to - 1, 0, row)
    return
  }
  const other = existingRow(rows, (move.before ?? move.after) as RowRef)
  if (other === row) throw new ArrangeError('A row cannot be placed relative to itself.')
  rows.splice(rows.indexOf(row), 1)
  rows.splice(rows.indexOf(other) + (move.after !== undefined ? 1 : 0), 0, row)
}

function renameRow<T>(rows: Row<T>[], move: Extract<ArrangeMove, { op: 'renameRow' }>): void {
  const row = existingRow(rows, move.row)
  const name = cleanRow(move.name)
  if (name === undefined) throw new ArrangeError('A row name cannot be empty.')
  if (/^\d+$/.test(name))
    throw new ArrangeError('A row name cannot be only digits: those are row numbers.')
  const taken = rows.find(
    (entry) => entry !== row && entry.name?.toLowerCase() === name.toLowerCase(),
  )
  if (taken) throw new ArrangeError(`Another row is already named "${taken.name}".`)
  row.name = name
}
