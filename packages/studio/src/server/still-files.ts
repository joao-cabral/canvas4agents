/// <reference types="node" />
// Images of the artboards as the Studio last drew them, so a canvas opened again shows its pages at
// once. They are a cache: outside every project (never in Git), in this person's folder on this
// machine, open to this person only, and losing any costs only drawing it again.
import { readdir, readFile, rm, stat, utimes } from 'node:fs/promises'
import path from 'node:path'
import { atomicWrite, canvasHome } from '@canvas4agents/workspace'

/** An image of an artboard, and the heights (page px) the page had when it was drawn. */
export type StillFile = {
  data: Uint8Array
  type: 'image/webp' | 'image/png'
  pageHeight: number
  height: number
  /** Drawn before the page's fonts and images came. */
  partial?: boolean
}

/** Largest image kept, in bytes. */
export const STILL_LIMIT = 24 * 1024 * 1024
/** What all of them may take on disk; the ones not seen for longest go first. */
const TOTAL_LIMIT = 256 * 1024 * 1024
/** Not seen for this long, they go in any case: a design deleted long ago leaves no image. */
const UNUSED_MS = 30 * 24 * 60 * 60 * 1000
/** How often reading one marks it as seen. */
const SEEN_EVERY_MS = 60 * 60 * 1000
/** Saves between two cleanings. */
const SAVES_PER_PRUNE = 100
const HEIGHT_LIMIT = 200_000

const KEY = /^[0-9a-f]{64}$/
const isHeight = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= HEIGHT_LIMIT

/** The type of an image by its first bytes; `undefined` when it is not one a page draws. */
function typeOf(data: Uint8Array): StillFile['type'] | undefined {
  const at = (from: number, text: string) =>
    [...text].every((char, index) => data[from + index] === char.charCodeAt(0))
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp'
  if (data[0] === 0x89 && at(1, 'PNG\r\n')) return 'image/png'
  return undefined
}

/**
 * The folder of images (default `stills` in `canvasHome()`'s `cache`). A file is a line of JSON with
 * the heights, then the image; its name is the key, which stands for the content it shows.
 */
export function createStillFiles(options: { folder?: string; totalLimit?: number } = {}) {
  const folder = options.folder ?? path.join(canvasHome(), 'cache', 'stills')
  const limit = options.totalLimit ?? TOTAL_LIMIT
  const fileOf = (key: string) => path.join(folder, `${key}.still`)
  let saves = 0

  async function prune(): Promise<void> {
    const names = (await readdir(folder).catch(() => [])).filter((name) => name.endsWith('.still'))
    const files = (
      await Promise.all(
        names.map(async (name) => {
          const file = path.join(folder, name)
          const info = await stat(file).catch(() => undefined)
          return info && { file, size: info.size, seen: info.mtimeMs }
        }),
      )
    ).filter((entry) => entry !== undefined)
    files.sort((a, b) => b.seen - a.seen)
    let total = 0
    for (const { file, size, seen } of files) {
      total += size
      if (total > limit || Date.now() - seen > UNUSED_MS) await rm(file, { force: true })
    }
  }

  return {
    prune,
    /** The image under `key`; `undefined` when there is none (or the file is not a whole one). */
    async read(key: unknown): Promise<StillFile | undefined> {
      if (typeof key !== 'string' || !KEY.test(key)) return undefined
      const file = fileOf(key)
      try {
        const bytes = await readFile(file)
        const end = bytes.indexOf(10)
        const { pageHeight, height, size, partial } = JSON.parse(
          bytes.subarray(0, end).toString('utf8'),
        )
        const data = new Uint8Array(bytes.subarray(end + 1))
        const type = typeOf(data)
        if (!type || data.length !== size || !isHeight(pageHeight) || !isHeight(height)) {
          return undefined
        }
        const now = Date.now()
        if (now - (await stat(file)).mtimeMs > SEEN_EVERY_MS) {
          await utimes(file, now / 1000, now / 1000)
        }
        return { data, type, pageHeight, height, ...(partial === true ? { partial: true } : {}) }
      } catch {
        return undefined
      }
    },
    /** Keeps an image; `false` when it is not one (or the key or heights are not theirs). */
    async save(key: unknown, still: Omit<StillFile, 'type'>): Promise<boolean> {
      const { data, pageHeight, height, partial } = still
      if (typeof key !== 'string' || !KEY.test(key)) return false
      if (!isHeight(pageHeight) || !isHeight(height)) return false
      if (!(data instanceof Uint8Array) || data.length > STILL_LIMIT || !typeOf(data)) return false
      const head = Buffer.from(
        `${JSON.stringify({ pageHeight, height, size: data.length, ...(partial === true ? { partial } : {}) })}\n`,
      )
      await atomicWrite(fileOf(key), Buffer.concat([head, data]), 0o600)
      // The first save of a run cleans too: most runs save few.
      if (saves++ % SAVES_PER_PRUNE === 0) await prune()
      return true
    },
  }
}

export type StillFiles = ReturnType<typeof createStillFiles>
