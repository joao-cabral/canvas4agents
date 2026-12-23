/// <reference types="node" />
import { randomBytes } from 'node:crypto'
import { readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import type { Artboard } from './canvas-file.js'
import { atomicWrite } from './canvas-file.js'

/** An artboard taken out, with what puts it back where it was. */
export type TrashItem = {
  readonly artboard: Artboard
  readonly html: string
  /** Its place in the file's list when it went. */
  readonly index: number
}

/** What one removal took out of one canvas file. */
export type TrashEntry = {
  readonly id: string
  /** Slug of the canvas file. */
  readonly file: string
  readonly createdAt: number
  readonly items: readonly TrashItem[]
  /** The proposal kept, with the design it was made for: a restore makes it a proposal again. */
  readonly kept?: {
    readonly id: string
    readonly basedOn: string
    /** Its entry and place before it took the current design's place in a screen. */
    readonly was?: { readonly artboard: Artboard; readonly index: number }
  }
}

/** Removals kept for Undo; the oldest go first. */
export const TRASH_LIMIT = 20

const ENTRY = /^[0-9a-z]{9}-[0-9a-f]{8}$/

/**
 * Artboards removed by "Keep this" (or any undoable removal), one JSON file per removal in a
 * folder, so Undo works after a restart. Keeps the latest {@link TRASH_LIMIT}.
 */
export class Trash {
  readonly #folder: () => string
  readonly limit: number

  /** `folder`: a function when it may move (the canvas of a project). */
  constructor(folder: string | (() => string), options: { limit?: number } = {}) {
    this.#folder = typeof folder === 'string' ? () => folder : folder
    this.limit = options.limit ?? TRASH_LIMIT
  }

  get folder(): string {
    return this.#folder()
  }

  /** Keeps a removal; answers its id. */
  async put(
    file: string,
    items: readonly TrashItem[],
    options: { now?: number; kept?: TrashEntry['kept'] } = {},
  ): Promise<string> {
    const { now = Date.now(), kept } = options
    // Time first, fixed width: the names sort in the order the removals happened.
    const id = `${now.toString(36).padStart(9, '0')}-${randomBytes(4).toString('hex')}`
    const entry: TrashEntry = { id, file, createdAt: now, items, ...(kept ? { kept } : {}) }
    await atomicWrite(this.#path(id), `${JSON.stringify(entry)}\n`)
    const ids = await this.list()
    for (const old of ids.slice(0, Math.max(0, ids.length - this.limit))) {
      await rm(this.#path(old), { force: true })
    }
    return id
  }

  /** The removal `id`, taken out of the trash; `undefined` when it is not there (or not `file`'s). */
  async take(id: string, file?: string): Promise<TrashEntry | undefined> {
    if (!ENTRY.test(id)) return undefined
    let entry: TrashEntry
    try {
      entry = JSON.parse(await readFile(this.#path(id), 'utf8')) as TrashEntry
    } catch {
      return undefined
    }
    if (file !== undefined && entry.file !== file) return undefined
    await rm(this.#path(id), { force: true })
    return entry
  }

  /** Ids kept, oldest first. */
  async list(): Promise<string[]> {
    const names = await readdir(this.folder).catch(() => [] as string[])
    return names
      .filter((name) => name.endsWith('.json') && ENTRY.test(name.slice(0, -5)))
      .map((name) => name.slice(0, -5))
      .sort()
  }

  #path(id: string) {
    return path.join(this.folder, `${id}.json`)
  }
}
