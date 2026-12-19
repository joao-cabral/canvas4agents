/// <reference types="node" />
import { randomBytes } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import {
  contentVersion,
  type DocumentInfo,
  type DocumentStore,
  documentInfo,
  type StoredDocument,
} from 'canvas4agents/agent'

export type DirectoryStoreOptions = {
  /** File extensions that count as documents. Default `.html` and `.htm`. */
  extensions?: readonly string[]
}

const SKIPPED_DIRECTORIES = new Set(['node_modules', 'dist', 'build'])

/**
 * Documents = the HTML files under a folder (id = path relative to it, with `/`). The version is
 * a hash of the file, so an edit made in any text editor shows up as a new version; writes go to
 * a temporary file renamed over the original (atomic on the same disk).
 */
export type DirectoryStore = DocumentStore & {
  /** A new `.html` file at the folder's top, named after `name` (made unique). */
  create(name: string, html: string): Promise<StoredDocument>
}

export function createDirectoryStore(
  directory: string,
  options: DirectoryStoreOptions = {},
): DirectoryStore {
  const root = resolve(directory)
  const extensions = (options.extensions ?? ['.html', '.htm']).map((ext) => ext.toLowerCase())
  // Version each file had after this process wrote it: anything else was edited by a person.
  const writtenByAgent = new Map<string, string>()
  const queues = new Map<string, Promise<unknown>>()

  const pathOf = (id: string): string | undefined => {
    if (!id || id.includes('\0')) return undefined
    const path = resolve(root, id)
    if (path !== root && !path.startsWith(root + sep)) return undefined
    if (!extensions.some((ext) => path.toLowerCase().endsWith(ext))) return undefined
    return path
  }

  const load = async (id: string): Promise<StoredDocument | undefined> => {
    const path = pathOf(id)
    if (!path) return undefined
    let html: string
    try {
      html = await readFile(path, 'utf8')
    } catch {
      return undefined
    }
    const version = contentVersion(html)
    return {
      id,
      name: basename(path),
      html,
      version,
      editedBy: writtenByAgent.get(id) === version ? 'agent' : 'human',
    }
  }

  const walk = async (directoryPath: string): Promise<string[]> => {
    const entries = await readdir(directoryPath, { withFileTypes: true })
    const found: string[] = []
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue
      const path = join(directoryPath, entry.name)
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRECTORIES.has(entry.name)) found.push(...(await walk(path)))
      } else if (extensions.some((ext) => entry.name.toLowerCase().endsWith(ext))) {
        found.push(relative(root, path).split(sep).join('/'))
      }
    }
    return found
  }

  /** One write at a time per file, so two calls of this process cannot interleave. */
  const serialized = <T>(id: string, task: () => Promise<T>): Promise<T> => {
    const previous = queues.get(id) ?? Promise.resolve()
    const next = previous.then(task, task)
    queues.set(
      id,
      next.catch(() => undefined),
    )
    return next
  }

  const writeAtomic = async (path: string, html: string) => {
    const temporary = join(
      dirname(path),
      `.${basename(path)}.${randomBytes(6).toString('hex')}.tmp`,
    )
    try {
      await writeFile(temporary, html, 'utf8')
      await rename(temporary, path)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
  }

  return {
    create: async (name, html) => {
      const base =
        name
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 60) || 'page'
      const extension = extensions[0] ?? '.html'
      await mkdir(root, { recursive: true })
      for (let count = 1; ; count++) {
        const id = `${count === 1 ? base : `${base}-${count}`}${extension}`
        const path = pathOf(id) as string
        try {
          // `wx`: never over a file that exists.
          await writeFile(path, '', { flag: 'wx' })
        } catch {
          continue
        }
        await writeAtomic(path, html)
        writtenByAgent.set(id, contentVersion(html))
        return (await load(id)) as StoredDocument
      }
    },
    list: async () => {
      const ids = (await walk(root)).sort()
      const documents = await Promise.all(ids.map(load))
      return documents
        .filter((document): document is StoredDocument => Boolean(document))
        .map((document): DocumentInfo => documentInfo(document))
    },
    get: load,
    put: (id, html, { baseVersion, editedBy }) =>
      serialized(id, async () => {
        const current = await load(id)
        if (!current || current.version !== baseVersion) {
          return { ok: false, ...(current ? { current } : {}) }
        }
        await writeAtomic(pathOf(id) as string, html)
        const version = contentVersion(html)
        if (editedBy === 'agent') writtenByAgent.set(id, version)
        else writtenByAgent.delete(id)
        return { ok: true, version }
      }),
  }
}
