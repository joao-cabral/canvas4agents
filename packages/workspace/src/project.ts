/// <reference types="node" />
// The canvas files of a project folder: one repo can hold "Landing", "Dashboard", "Components"…,
// each a canvas of its own with its artboards and comments.
//
// Layout, inside the project's canvas folder (`place.ts` says where that is):
//   files.json                 the index: names and order of the files, the one the editor shows
//   files/<slug>/              one canvas file: <id>.html, canvas.json, comments.json, and boards
//                              of the old <board>/<variation>.html layout moved in with it
//   .trash/                    what "Keep this" removed, for Undo (the latest 20)
//
// Canvas files live only under `files/`, so a folder of the canvas folder itself is never taken
// for one. Before files existed, the canvas folder held one canvas directly; the first sync moves
// it into the file "Main" (see `migrate`).
import { cp, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import {
  type CollectionInfo,
  type CollectionStore,
  DEFAULT_COMPONENTS_COLLECTION,
  type DocumentStore,
} from 'canvas4agents/agent'
import { atomicWrite, CanvasFile, canvasKey, slug } from './canvas-file.js'
import { ensureFolder } from './canvas-home.js'
import {
  CanvasPlace,
  type CanvasPlaceInfo,
  type CanvasPlaceKind,
  type CanvasPlaceOptions,
  DEFAULT_FOLDER,
  EXPORTS_FOLDER,
  FILES_FOLDER,
  FILES_INDEX,
  isFileSlug,
  legacyEntries,
  MAIN_FILE,
  STAGING,
  TRASH_FOLDER,
} from './place.js'
import { Trash } from './trash.js'

export {
  DEFAULT_FOLDER,
  EXPORTS_FOLDER,
  FILES_FOLDER,
  FILES_INDEX,
  isFileSlug,
  MAIN_FILE,
  STAGING,
  TRASH_FOLDER,
}

/** The file of the project's components (`readComponents` in canvas4agents/agent). */
export const COMPONENTS_FILE = {
  slug: 'components',
  name: DEFAULT_COMPONENTS_COLLECTION,
} as const

export interface FileEntry {
  readonly slug: string
  readonly name: string
  readonly createdAt: number
}

/** "landing-page" as "Landing page", for a file folder the index does not name. */
export function titleOf(fileSlug: string): string {
  const text = fileSlug.replace(/-/g, ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** Reads the index, dropping entries that are not valid. */
export function parseFilesIndex(raw: unknown): { files: FileEntry[]; open?: string } {
  const value = raw !== null && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const seen = new Set<string>()
  const files: FileEntry[] = []
  for (const entry of Array.isArray(value.files) ? value.files : []) {
    const { slug: fileSlug, name, createdAt } = (entry ?? {}) as Record<string, unknown>
    if (!isFileSlug(fileSlug) || seen.has(fileSlug)) continue
    seen.add(fileSlug)
    files.push({
      slug: fileSlug,
      name: typeof name === 'string' && name.trim() ? name.trim().slice(0, 200) : titleOf(fileSlug),
      createdAt: typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : 0,
    })
  }
  return { files, ...(isFileSlug(value.open) ? { open: value.open } : {}) }
}

const exists = (file: string) =>
  stat(file).then(
    () => true,
    () => false,
  )

/**
 * The canvas files of one project folder, also a {@link CollectionStore} (one collection per
 * file) for the agent contract. Its key (the folder's) names it in URLs; each file has a key of
 * its own.
 */
export class Project implements CollectionStore {
  readonly key: string
  readonly directory: string
  readonly name: string
  /** What "Keep this" removed, shared by the files. */
  readonly trash: Trash
  readonly #place: CanvasPlace
  #entries: FileEntry[] = []
  readonly #canvases = new Map<string, CanvasFile>()
  #open: string | undefined
  /** Counts the changes made here: what was read before one is not kept after it. */
  #changes = 0
  #syncing: Promise<void> | undefined
  #syncedAt = 0

  /**
   * `options`: the canvas folder, relative to `directory`, or {@link CanvasPlaceOptions}. Without
   * a folder the canvas is where the project has one ({@link DEFAULT_FOLDER}, also of the main
   * worktree), else on this computer, out of Git.
   */
  constructor(directory: string, options: string | CanvasPlaceOptions = {}) {
    this.directory = path.resolve(directory)
    this.#place = new CanvasPlace(
      this.directory,
      typeof options === 'string' ? { folder: options } : options,
    )
    this.key = canvasKey(this.directory)
    this.name = path.basename(this.directory) || this.directory
    this.trash = new Trash(() => path.join(this.root, TRASH_FOLDER))
  }

  /** The canvas folder, absolute. It changes when the canvas moves ({@link sync}). */
  get root(): string {
    return this.#place.root
  }

  /** Where the canvas is and where {@link move} would put it. */
  get place(): CanvasPlaceInfo {
    return this.#place.info
  }

  /**
   * Moves the canvas, with its trash and its comments, into the project's folder or to this
   * computer's (out of Git). A linked worktree's goes to the main one, so every worktree keeps
   * showing it. Rejects with a `CanvasMoveError`, and moves nothing, when there is one there.
   */
  async move(kind: CanvasPlaceKind): Promise<CanvasPlaceInfo> {
    await this.sync(0)
    await this.#place.move(kind)
    await this.sync(0)
    return this.place
  }

  /** The files in order; a folder without any has "Main", made on its first write. */
  files(): CanvasFile[] {
    const entries = this.#entries.length ? this.#entries : [{ ...MAIN_FILE, createdAt: 0 }]
    return entries.map((entry) => this.#canvas(entry))
  }

  /** A file by slug or name (any case), or undefined. */
  file(ref: string | undefined): CanvasFile | undefined {
    if (!ref?.trim()) return undefined
    const wanted = ref.trim().toLowerCase()
    const files = this.files()
    return (
      files.find((file) => file.slug === wanted) ??
      files.find((file) => file.fileName.toLowerCase() === wanted) ??
      files.find((file) => file.slug === slug(wanted, ''))
    )
  }

  /** A file by its key. */
  byKey(key: string): CanvasFile | undefined {
    return this.files().find((file) => file.key === key)
  }

  /** The file the editor showed last, as it reported it (`setOpen`). */
  get open(): string | undefined {
    return this.#open && this.file(this.#open) ? this.#open : undefined
  }

  /**
   * The slug the agent's default file has without asking anyone: the one the editor showed last,
   * else the first. A host may refine it with the live editor and recent changes.
   */
  defaultSlug(): string {
    return this.open ?? this.files()[0]?.slug ?? MAIN_FILE.slug
  }

  /**
   * Reads the index and the files folder again, after moving an old single canvas into "Main".
   * Runs at most once per `minAge` ms; callers in between share the last run.
   */
  async sync(minAge = 500): Promise<void> {
    if (this.#syncing) return this.#syncing
    if (Date.now() - this.#syncedAt < minAge) return
    this.#syncing = this.#read().finally(() => {
      this.#syncedAt = Date.now()
      this.#syncing = undefined
    })
    return this.#syncing
  }

  async #read(): Promise<void> {
    await this.#place.settle()
    for (;;) {
      const { root } = this
      const changes = this.#changes
      if (await this.#unmigrated()) await this.#place.change(() => this.#migrate())
      const { entries, open } = await this.#scan()
      this.#place.refresh()
      if (this.root !== root) continue
      if (changes === this.#changes) this.#take(entries, open)
      return
    }
  }

  /** One change of the file list at a time, in any process, from what is on disk now. */
  #change<T>(task: () => Promise<T>): Promise<T> {
    return this.#place.change(async () => {
      this.#changes++
      try {
        await this.#migrate()
        const { entries, open } = await this.#scan()
        this.#take(entries, open)
        return await task()
      } finally {
        this.#changes++
      }
    })
  }

  /** Whether any file has an artboard. */
  async exists(): Promise<boolean> {
    await this.sync(0)
    for (const file of this.files()) if (await file.exists()) return true
    return false
  }

  /** When an artboard file of any canvas file last changed (ms), 0 without artboards. */
  async lastChange(): Promise<number> {
    let last = 0
    for (const file of this.files()) last = Math.max(last, await file.lastChange())
    return last
  }

  /** The file whose artboards changed last, else the first. */
  async recent(): Promise<CanvasFile> {
    await this.sync()
    let best: { file: CanvasFile; at: number } | undefined
    for (const file of this.files()) {
      const at = await file.lastChange()
      if (!best || at > best.at) best = { file, at }
    }
    return best?.file ?? this.#canvas({ ...MAIN_FILE, createdAt: 0 })
  }

  /**
   * Makes a canvas file named `name` (a copy of the file `from` when given) and lists it after
   * the others (a copy right after its source). An existing name answers its file.
   */
  async createFile(
    name: string,
    options: { from?: string; now?: number } = {},
  ): Promise<CanvasFile> {
    return this.#change(async () => {
      const trimmed = name.trim().slice(0, 200) || 'Untitled'
      const source = options.from ? this.file(options.from) : undefined
      if (options.from && !source) throw new Error(`No canvas file "${options.from}".`)
      const same = this.files().find(
        (file) => file.fileName.toLowerCase() === trimmed.toLowerCase(),
      )
      if (same && !source) return same
      this.#entries = this.#listed()
      const taken = new Set(this.#entries.map((entry) => entry.slug))
      const base = slug(trimmed, 'file')
      let fileSlug = base
      for (let count = 2; taken.has(fileSlug); count++) fileSlug = `${base.slice(0, 36)}-${count}`
      const folder = this.#folder(fileSlug)
      if (source) {
        // Copied aside first, so the new file appears whole or not at all.
        const staging = path.join(this.root, FILES_FOLDER, `.copy-${fileSlug}`)
        await rm(staging, { recursive: true, force: true })
        await ensureFolder(path.dirname(staging))
        if (await exists(source.root)) {
          await cp(source.root, staging, {
            recursive: true,
            filter: (file) => !path.basename(file).startsWith('.') || file === source.root,
          })
        } else {
          await ensureFolder(staging)
        }
        await rename(staging, folder)
      } else {
        await ensureFolder(folder)
      }
      const entry = { slug: fileSlug, name: trimmed, createdAt: options.now ?? Date.now() }
      const at = source ? this.#entries.findIndex((item) => item.slug === source.slug) : -1
      this.#entries =
        at < 0
          ? [...this.#entries, entry]
          : [...this.#entries.slice(0, at + 1), entry, ...this.#entries.slice(at + 1)]
      await this.#saveIndex()
      return this.#canvas(entry)
    })
  }

  /** Renames a file; its slug, folder and key stay. Another file's name is refused. */
  async renameFile(fileSlug: string, name: string): Promise<CanvasFile | undefined> {
    return this.#change(async () => {
      const trimmed = name.trim().slice(0, 200)
      const file = this.files().find((item) => item.slug === fileSlug)
      if (!file || !trimmed) return undefined
      const other = this.files().find(
        (item) => item.slug !== fileSlug && item.fileName.toLowerCase() === trimmed.toLowerCase(),
      )
      if (other) throw new Error(`Another file is named "${other.fileName}".`)
      this.#entries = this.#listed().map((entry) =>
        entry.slug === fileSlug ? { ...entry, name: trimmed } : entry,
      )
      file.fileName = trimmed
      await this.#saveIndex()
      return file
    })
  }

  /** Deletes a file's folder: its artboards and comments. The last file cannot go. */
  async deleteFile(fileSlug: string): Promise<boolean> {
    return this.#change(async () => {
      const files = this.files()
      if (!files.some((file) => file.slug === fileSlug)) return false
      if (files.length < 2) throw new Error('A canvas needs one file; this is the last.')
      const { privateComments } = files.find((file) => file.slug === fileSlug) as CanvasFile
      await rm(this.#folder(fileSlug), { recursive: true, force: true })
      await rm(privateComments, { force: true })
      this.#entries = this.#listed().filter((entry) => entry.slug !== fileSlug)
      this.#canvases.delete(fileSlug)
      if (this.#open === fileSlug) this.#open = this.#entries[0]?.slug
      await this.#saveIndex()
      return true
    })
  }

  /** Remembers the file the editor shows (the agent's default, and the editor's next start). */
  async setOpen(fileSlug: string): Promise<boolean> {
    await this.sync()
    if (!this.files().some((file) => file.slug === fileSlug)) return false
    if (this.#open === fileSlug) return true
    // A folder with no file of its own yet keeps nothing on disk.
    if (!this.#entries.length) {
      this.#open = fileSlug
      return true
    }
    return this.#change(async () => {
      if (!this.files().some((file) => file.slug === fileSlug)) return false
      this.#open = fileSlug
      await this.#saveIndex()
      return true
    })
  }

  /**
   * Moves the old single canvas of the canvas folder (artboards, manifest, comments, old board
   * folders) into a new file "Main". Each step is a rename inside the canvas folder, so nothing
   * is copied or lost; a run cut short leaves the staging folder, which the next run finishes,
   * or a file folder the index does not list yet, which the scan adds. With nothing old left
   * and no staging folder it does nothing, so it can run on every change.
   */
  async #migrate(): Promise<void> {
    if (!(await this.#unmigrated())) return
    const staging = path.join(this.root, STAGING)
    const legacy = legacyEntries(this.root)
    await ensureFolder(staging)
    for (const name of legacy) {
      const target = path.join(staging, name)
      if (await exists(target)) continue
      await rename(path.join(this.root, name), target)
    }
    const index = await this.#readIndex()
    const folders = await this.#folders()
    let fileSlug: string = MAIN_FILE.slug
    for (let count = 2; folders.includes(fileSlug); count++) fileSlug = `${MAIN_FILE.slug}-${count}`
    await ensureFolder(path.join(this.root, FILES_FOLDER))
    await rename(staging, this.#folder(fileSlug))
    this.#entries = [
      { slug: fileSlug, name: MAIN_FILE.name, createdAt: Date.now() },
      ...index.files.filter((entry) => entry.slug !== fileSlug),
    ]
    this.#open = fileSlug
    await this.#saveIndex()
  }

  /** Files exist already: old files written later by an older version stay where they are. */
  async #unmigrated(): Promise<boolean> {
    if (await exists(path.join(this.root, STAGING))) return true
    return !(await exists(path.join(this.root, FILES_INDEX))) && legacyEntries(this.root).length > 0
  }

  async #scan(): Promise<{ entries: FileEntry[]; open?: string }> {
    const index = await this.#readIndex()
    const folders = new Set(await this.#folders())
    const listed = index.files.filter((entry) => folders.has(entry.slug))
    const known = new Set(listed.map((entry) => entry.slug))
    const extra = [...folders]
      .filter((folder) => !known.has(folder))
      .sort()
      .map((folder) => ({ slug: folder, name: titleOf(folder), createdAt: 0 }))
    return { entries: [...listed, ...extra], ...(index.open ? { open: index.open } : {}) }
  }

  #take(entries: FileEntry[], open: string | undefined): void {
    this.#entries = entries
    if (open) this.#open = open
    for (const entry of this.#entries) {
      const canvas = this.#canvases.get(entry.slug)
      if (canvas) canvas.fileName = entry.name
    }
  }

  async #readIndex(): Promise<ReturnType<typeof parseFilesIndex>> {
    try {
      return parseFilesIndex(JSON.parse(await readFile(path.join(this.root, FILES_INDEX), 'utf8')))
    } catch {
      return { files: [] }
    }
  }

  /** The file folders under `files/` (folders only: files there are not canvas files). */
  async #folders(): Promise<string[]> {
    const entries = await readdir(path.join(this.root, FILES_FOLDER), {
      withFileTypes: true,
    }).catch(() => [])
    return entries
      .filter((entry) => entry.isDirectory() && isFileSlug(entry.name))
      .map((entry) => entry.name)
  }

  /** The entries to write: the listed ones, or "Main" for a folder that had none yet. */
  #listed(): FileEntry[] {
    return this.#entries.length ? this.#entries : [{ ...MAIN_FILE, createdAt: Date.now() }]
  }

  async #saveIndex(): Promise<void> {
    this.#entries = this.#listed()
    const body = { version: 1, files: this.#entries, ...(this.#open ? { open: this.#open } : {}) }
    await atomicWrite(path.join(this.root, FILES_INDEX), `${JSON.stringify(body, null, 2)}\n`)
  }

  #folder(fileSlug: string): string {
    return path.join(this.root, FILES_FOLDER, fileSlug)
  }

  #canvas(entry: FileEntry): CanvasFile {
    let canvas = this.#canvases.get(entry.slug)
    if (!canvas) {
      canvas = new CanvasFile(this.directory, path.join(this.root, FILES_FOLDER, entry.slug), {
        ...entry,
        trash: this.trash,
        place: this.#place,
      })
      this.#canvases.set(entry.slug, canvas)
    }
    canvas.fileName = entry.name
    return canvas
  }

  /** The files as collections (`CollectionStore`). */
  async collections(): Promise<CollectionInfo[]> {
    await this.sync()
    const files = this.files()
    for (const file of files) await file.sync()
    return files.map((file) => {
      const entry = this.#entries.find((item) => item.slug === file.slug)
      return {
        slug: file.slug,
        name: file.fileName,
        count: file.list().length,
        ...(entry?.createdAt ? { createdAt: new Date(entry.createdAt).toISOString() } : {}),
      }
    })
  }

  /** A file's artboards as a {@link DocumentStore}, by slug or name. */
  async collection(ref: string): Promise<DocumentStore | undefined> {
    await this.sync()
    return this.file(ref)?.store()
  }

  /** A new file (`createFile`) as a collection. */
  async create(name: string, options: { from?: string } = {}): Promise<CollectionInfo> {
    const file = await this.createFile(name, options)
    await file.sync(0)
    return { slug: file.slug, name: file.fileName, count: file.list().length }
  }
}

/** The projects of several folders, one {@link Project} per folder for the whole process. */
export class Workspace {
  readonly #byDirectory = new Map<string, Project>()
  /** The canvas folder chosen for every project, relative to it; none by default. */
  readonly folder: string | undefined
  readonly #options: CanvasPlaceOptions

  /** `options`: where the canvases are, as for {@link Project}. */
  constructor(options: CanvasPlaceOptions = {}) {
    this.folder = options.folder
    this.#options = options
  }

  /** The project of `directory`, made on first use (nothing is read until it syncs). */
  open(directory: string): Project {
    const resolved = path.resolve(directory)
    let project = this.#byDirectory.get(resolved)
    if (!project) {
      project = new Project(resolved, this.#options)
      this.#byDirectory.set(resolved, project)
    }
    return project
  }

  byKey(key: string): Project | undefined {
    return [...this.#byDirectory.values()].find((project) => project.key === key)
  }

  /** The canvas file with this key and its project, reading the folders again when unknown. */
  async fileByKey(key: string): Promise<{ project: Project; file: CanvasFile } | undefined> {
    const find = () => {
      for (const project of this.#byDirectory.values()) {
        const file = project.byKey(key)
        if (file) return { project, file }
      }
      return undefined
    }
    const found = find()
    if (found) return found
    for (const project of this.#byDirectory.values()) await project.sync()
    return find()
  }

  list(): Project[] {
    return [...this.#byDirectory.values()]
  }
}

/** The project of one folder, read once (migrating an old single canvas into "Main"). */
export async function openProject(
  directory: string,
  options: CanvasPlaceOptions = {},
): Promise<Project> {
  const project = new Project(directory, options)
  await project.sync(0)
  return project
}
