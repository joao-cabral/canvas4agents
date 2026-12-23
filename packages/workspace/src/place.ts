/// <reference types="node" />
// Where the canvas of a project folder is, and moving it.
//
// A new project's canvas is on this computer, out of Git, in `<canvasHome()>/projects/<name>-<hash>/`:
// one per clone, whatever worktree or session opens it. A project that has its canvas in
// `.canvas4agents/` keeps it there. The place is worked out from the disk every time, so every
// process gives the same answer, also right after another one moved the canvas.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import {
  copyFile,
  lstat,
  open,
  readdir,
  readFile,
  readlink,
  rm,
  rmdir,
  symlink,
  utimes,
  writeFile,
} from 'node:fs/promises'
import path from 'node:path'
import { atomicWrite, canvasKey, isArtboardId, slug } from './canvas-file.js'
import { canonical, canvasHome, ensureFolder } from './canvas-home.js'
import { OutsideProjectError } from './export-file.js'
import { type GitProject, gitProject } from './git-project.js'
import { withLock, withLocks } from './lock.js'

/** The canvas folder inside a project, relative to it, by default. */
export const DEFAULT_FOLDER = '.canvas4agents'
/** The index of a project's canvas files, inside the canvas folder. */
export const FILES_INDEX = 'files.json'
/** The folder of the canvas files, inside the canvas folder. */
export const FILES_FOLDER = 'files'
/** Where a migration gathers the old canvas before it becomes a file (resumed after a crash). */
export const STAGING = '.migrating'
/** The file a folder starts with, and the one an old single canvas becomes. */
export const MAIN_FILE = { slug: 'main', name: 'Main' } as const
/** What "Keep this" removed, inside the canvas folder. */
export const TRASH_FOLDER = '.trash'
/** Where the agent's exports go by default (canvas_export), in the project's `.canvas4agents/`. */
export const EXPORTS_FOLDER = 'exports'
/** The canvas folder's settings file. */
export const SETTINGS_FILE = 'settings.json'
/** Where the projects' canvases are, inside `canvasHome()`. */
export const PROJECTS_FOLDER = 'projects'
/** In a canvas folder on this computer: the project it belongs to, and the moves of its canvas. */
export const PROJECT_RECORD = 'project.json'

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/

/** Whether `value` is a canvas file's slug (a folder name under `files/`). */
export function isFileSlug(value: unknown): value is string {
  return typeof value === 'string' && SLUG.test(value)
}

export type CanvasPlaceOptions = {
  /** The canvas folder, relative to the project: always there, whatever else exists. */
  folder?: string
  /**
   * Other folders, relative to the project, where a host kept its canvases before: one with a
   * canvas is used where it is, as `.canvas4agents/` is.
   */
  earlier?: readonly string[]
}

/** `computer`: this person's folder, out of Git. `project`: the project's folder. */
export type CanvasPlaceKind = 'project' | 'computer'

/** Where a canvas is, for people. */
export type CanvasPlaceInfo = {
  kind: CanvasPlaceKind
  folder: string
  /** Where a move would put it; none when its folder was chosen (`folder`). */
  other?: string
  /**
   * In a linked Git worktree, which ones see the canvas once it is in the project: `all` (it goes
   * to the main one) or `this` only (a bare repository has no main one).
   */
  worktrees?: 'all' | 'this'
}

/** Why a canvas was not moved: it is where it was. */
export class CanvasMoveError extends Error {
  override name = 'CanvasMoveError'
}

type Move = { from: string; to: string }
type ProjectRecord = {
  version: 1
  /** The project's folder (the main worktree's). */
  path: string
  /** A move under way: `to` is a partial copy until `copied`, then `from` is what is left over. */
  move?: Move & { copied: boolean }
  /** The moves made, oldest first. */
  moved?: Move[]
}

type Found = {
  root: string
  kind: CanvasPlaceKind
  /** The folder on this computer, the one in the project, and the project's path. */
  home: string
  project: string
  id: string
  worktrees?: 'all' | 'this'
  record?: ProjectRecord
}

const MOVES_KEPT = 20
const AGAIN = Symbol('again')

/** Entries of a canvas folder that belong to the old single canvas. */
export function legacyEntries(root: string): string[] {
  const found: string[] = []
  for (const entry of entriesOf(root)) {
    // Exports may hold HTML files too: never an old board folder.
    if (entry.name.startsWith('.') || entry.name === EXPORTS_FOLDER) continue
    if (entry.isFile()) {
      const id = entry.name.endsWith('.html') ? entry.name.slice(0, -5) : ''
      if (isArtboardId(id) || entry.name === 'canvas.json' || entry.name === 'comments.json') {
        found.push(entry.name)
      }
    } else if (entry.isDirectory() && isArtboardId(entry.name)) {
      // A board folder of the old layout holds HTML files; the files folder holds folders only.
      const inside = entriesOf(path.join(root, entry.name))
      if (inside.some(({ name }) => name.endsWith('.html') && !name.startsWith('.')))
        found.push(entry.name)
    }
  }
  return found
}

function entriesOf(folder: string) {
  try {
    return readdirSync(folder, { withFileTypes: true })
  } catch {
    return []
  }
}

/** Whether a folder holds a canvas; exports and settings alone are none. */
export function hasCanvas(root: string): boolean {
  return (
    existsSync(path.join(root, FILES_INDEX)) ||
    existsSync(path.join(root, STAGING)) ||
    entriesOf(path.join(root, FILES_FOLDER)).some(
      (entry) => entry.isDirectory() && isFileSlug(entry.name),
    ) ||
    legacyEntries(root).length > 0
  )
}

/** The folder on this computer of the project named by `id` (`gitProject`). */
function homeFolder(id: string): string {
  // A bare repository is often `.bare` or `site.git`.
  const base = path.basename(id).replace(/\.git$/, '')
  const name = !base || base.startsWith('.') ? path.basename(path.dirname(id)) : base
  return path.join(canvasHome(), PROJECTS_FOLDER, `${slug(name, 'project')}-${canvasKey(id)}`)
}

function readRecord(home: string): ProjectRecord | undefined {
  try {
    const record = JSON.parse(readFileSync(path.join(home, PROJECT_RECORD), 'utf8'))
    return record && typeof record === 'object' && typeof record.path === 'string'
      ? record
      : undefined
  } catch {
    return undefined
  }
}

const writeRecord = (home: string, record: ProjectRecord) =>
  atomicWrite(path.join(home, PROJECT_RECORD), `${JSON.stringify(record, null, 2)}\n`, 0o600)

const same = (a: string, b: string) => a === b || canonical(a) === canonical(b)

/** The end of a move under way that is not the canvas: a partial copy, or what is left over. */
const deadEnd = (record: ProjectRecord | undefined) =>
  record?.move && (record.move.copied ? record.move.from : record.move.to)

/** `without`: a folder not to look in, as if its canvas had gone. */
function find(
  directory: string,
  { id, main }: GitProject,
  earlier: readonly string[],
  without?: string,
): Found {
  const home = homeFolder(id)
  const record = readRecord(home)
  const gone = [deadEnd(record), without].filter((root) => root !== undefined)
  const linked = main !== canonical(directory)
  const own = [DEFAULT_FOLDER, ...earlier].map((folder) => path.join(directory, folder))
  const mains =
    linked && main ? [DEFAULT_FOLDER, ...earlier].map((folder) => path.join(main, folder)) : []
  const inProject = [...own, ...mains].find(
    (root) => hasCanvas(root) && !gone.some((other) => same(other, root)),
  )
  return {
    root: inProject ?? home,
    kind: inProject ? 'project' : 'computer',
    home,
    project: (mains[0] ?? own[0]) as string,
    id,
    ...(linked ? { worktrees: main ? ('all' as const) : ('this' as const) } : {}),
    ...(record ? { record } : {}),
  }
}

/**
 * The canvas folder of a project folder. Everything that changes the canvas goes through
 * {@link change}, which keeps other processes out and follows the canvas when it moved.
 */
export class CanvasPlace {
  readonly directory: string
  readonly #fixed: string | undefined
  readonly #earlier: readonly string[]
  #git: GitProject | undefined
  #found: Found | undefined

  constructor(directory: string, options: CanvasPlaceOptions = {}) {
    this.directory = path.resolve(directory)
    this.#earlier = options.earlier ?? []
    this.#fixed =
      options.folder === undefined ? undefined : path.join(this.directory, options.folder)
    this.refresh()
  }

  /** The canvas folder, absolute, as of the last {@link refresh}. */
  get root(): string {
    return this.#fixed ?? (this.#found as Found).root
  }

  get info(): CanvasPlaceInfo {
    const found = this.#found
    if (!found) return { kind: 'project', folder: this.root }
    return {
      kind: found.kind,
      folder: found.root,
      other: found.kind === 'project' ? found.home : found.project,
      ...(found.worktrees ? { worktrees: found.worktrees } : {}),
    }
  }

  /** The folders this canvas was in before, the latest first. */
  get formerRoots(): string[] {
    const record = this.#found?.record
    const moves = [...(record?.moved ?? []), ...(record?.move?.copied ? [record.move] : [])]
    const roots: string[] = []
    let at = this.root
    for (const { from, to } of moves.reverse()) {
      if (!same(to, at)) continue
      roots.push(from)
      at = from
    }
    return roots
  }

  /** Looks where the canvas is now. */
  refresh(): void {
    if (this.#fixed !== undefined) return
    // A worktree deleted while a session has it open is still of the same project.
    if (!this.#git || existsSync(this.directory)) this.#git = gitProject(this.directory)
    this.#found = find(this.directory, this.#git, this.#earlier)
  }

  /** {@link refresh}, after finishing or undoing a move that was cut short. */
  async settle(): Promise<void> {
    this.refresh()
    if (!this.#found?.record?.move) return
    // Another process may be moving it right now: worth waiting for only when this is the end
    // it leaves.
    await this.#recover(this.#onDeadEnd() ? {} : { wait: 0 }).catch((error: unknown) => {
      if (this.#onDeadEnd()) throw error
    })
  }

  /**
   * Runs `task`, which changes the canvas in {@link root}, while nothing else does. Do not nest.
   */
  async change<T>(task: () => Promise<T>): Promise<T> {
    for (;;) {
      this.refresh()
      if (this.#onDeadEnd()) await this.#recover()
      const { root } = this
      const result = await withLock(root, async () => {
        this.refresh()
        if (this.root !== root || this.#onDeadEnd()) return AGAIN
        await this.#claim()
        return task()
      })
      if (result !== AGAIN) return result as T
    }
  }

  /**
   * Moves the canvas to the project's folder or to this computer's: it is copied and checked
   * first, then the copy becomes the canvas in one write, and only then the old one goes. Cut
   * short at any point, the canvas is whole in one of them. Rejects with a
   * {@link CanvasMoveError} (nothing moved) when there is a canvas there already.
   */
  async move(kind: CanvasPlaceKind): Promise<void> {
    if (!this.#found) {
      throw new CanvasMoveError('The folder of this canvas was chosen when canvas4agents started.')
    }
    this.refresh()
    if (this.#found.record?.move) await this.#recover()
    const { root: from, home, project } = this.#found
    if (this.#found.kind === kind) return
    const to = kind === 'project' ? project : home
    await withLocks([from, to], async () => {
      this.refresh()
      const found = this.#found as Found
      if (found.root !== from || found.record?.move) {
        throw new CanvasMoveError('The canvas changed meanwhile. Try again.')
      }
      if (hasCanvas(to)) {
        throw new CanvasMoveError(
          `There is another canvas in ${to}. Move or delete that one first: nothing was changed.`,
        )
      }
      // One of the main worktree, such as the same canvas from Git, would show in its place.
      const next = find(this.directory, this.#git as GitProject, this.#earlier, from)
      if (kind === 'computer' && next.kind === 'project') {
        throw new CanvasMoveError(
          `The project has another canvas, in ${next.root}, which would show instead. Move or delete that one first: nothing was changed.`,
        )
      }
      if (kind === 'project') assertInside(path.dirname(project), to)
      const record: ProjectRecord = {
        ...(found.record ?? { version: 1, path: found.id }),
        move: { from, to, copied: false },
      }
      try {
        await writeRecord(home, record)
        // A canvas without artboards yet: its place is a choice too.
        if (!hasCanvas(from)) {
          const files = [{ ...MAIN_FILE, createdAt: Date.now() }]
          await atomicWrite(
            path.join(from, FILES_INDEX),
            `${JSON.stringify({ version: 1, files }, null, 2)}\n`,
          )
        }
        await copyCanvas(from, to)
        if (kind === 'project') await ignoreLocalFiles(to)
        await writeRecord(home, { ...record, move: { from, to, copied: true } })
      } catch (error) {
        await finish(home).catch(() => {})
        if (error instanceof CanvasMoveError || error instanceof OutsideProjectError) throw error
        const reason = error instanceof Error ? error.message : String(error)
        throw new CanvasMoveError(`Could not move the canvas, it is where it was: ${reason}`)
      }
      // It moved. What cannot be deleted now is deleted by the next one that opens it.
      await finish(home).catch(() => {})
    })
    this.refresh()
  }

  #onDeadEnd(): boolean {
    const dead = deadEnd(this.#found?.record)
    return dead !== undefined && same(dead, this.root)
  }

  async #recover(options: { wait?: number } = {}): Promise<void> {
    const found = this.#found
    const move = found?.record?.move
    if (!found || !move) return
    // Once the locks are ours, whoever was moving it is gone.
    await withLocks([move.from, move.to], () => finish(found.home), options)
    this.refresh()
  }

  /** The folder on this computer says which project it is of. */
  async #claim(): Promise<void> {
    const found = this.#found
    if (found?.kind !== 'computer' || found.record) return
    await ensureFolder(found.home)
    await writeRecord(found.home, { version: 1, path: found.id })
  }
}

/** Ends the move in the record: deletes what is left where the canvas is not. */
async function finish(home: string): Promise<void> {
  const record = readRecord(home)
  if (!record?.move) return
  const { move, ...rest } = record
  const { from, to, copied } = move
  if (copied) {
    await dropPrivateComments(from, slugsOf(from))
    for (const name of canvasEntries(from)) {
      await rm(path.join(from, name), { recursive: true, force: true })
    }
    await removeIgnore(from)
    if (from !== home) await rmdir(from).catch(() => {})
  } else {
    // Only what the copy made: nothing else there is ours.
    for (const entry of (await treeOf(from, to)).reverse()) {
      const target = path.join(to, entry.path)
      if (entry.kind === 'folder') await rmdir(target).catch(() => {})
      else await rm(target, { force: true })
    }
    await dropPrivateComments(to, slugsOf(from))
    await removeIgnore(to)
    if (to !== home) await rmdir(to).catch(() => {})
  }
  const moved = [...(rest.moved ?? []), ...(copied ? [{ from, to }] : [])].slice(-MOVES_KEPT)
  await writeRecord(home, { ...rest, ...(moved.length ? { moved } : {}) })
}

/** The entries of a canvas folder that are the canvas: exports and anything unknown stay. */
function canvasEntries(root: string): string[] {
  const own = [FILES_INDEX, FILES_FOLDER, TRASH_FOLDER, SETTINGS_FILE, STAGING]
  const names = new Set([...own, ...legacyEntries(root)])
  return entriesOf(root)
    .map((entry) => entry.name)
    .filter((name) => names.has(name))
}

const slugsOf = (root: string) =>
  entriesOf(path.join(root, FILES_FOLDER))
    .map((entry) => entry.name)
    .filter(isFileSlug)

type TreeEntry = { path: string; kind: 'folder' | 'file' | 'link' }

/** All that a move from `root` to `to` takes, folders before what they hold. */
async function treeOf(root: string, to: string): Promise<TreeEntry[]> {
  const tree: TreeEntry[] = []
  const visit = async (relative: string) => {
    const info = await lstat(path.join(root, relative))
    const kind = info.isDirectory() ? 'folder' : info.isSymbolicLink() ? 'link' : 'file'
    tree.push({ path: relative, kind })
    if (kind !== 'folder') return
    for (const name of (await readdir(path.join(root, relative))).sort()) {
      await visit(path.join(relative, name))
    }
  }
  for (const name of canvasEntries(root)) {
    // The settings of this machine already there stay.
    if (name === SETTINGS_FILE && existsSync(path.join(to, name))) continue
    await visit(name)
  }
  return tree
}

/** Copies the canvas and checks the copy against what is there once it is done. */
async function copyCanvas(from: string, to: string): Promise<void> {
  const tree = await treeOf(from, to)
  await ensureFolder(to)
  for (const { path: relative, kind } of tree) {
    const source = path.join(from, relative)
    const target = path.join(to, relative)
    // A link there would lead the copy somewhere else.
    if ((await lstat(target).catch(() => undefined))?.isSymbolicLink()) {
      throw new OutsideProjectError(`${target} is a link: remove it to move the canvas there.`)
    }
    if (kind === 'folder') await ensureFolder(target)
    else if (kind === 'link') await symlink(await readlink(source), target)
    else {
      await copyFile(source, target)
      // The dates say which file and artboard changed last.
      const { atime, mtime } = await lstat(source)
      await utimes(target, atime, mtime)
    }
  }
  for (const fileSlug of slugsOf(from)) {
    await ensureFolder(path.dirname(privateCommentsFile(to)))
    await rm(privateCommentsFile(fileRoot(to, fileSlug)), { force: true })
    await copyFile(
      privateCommentsFile(fileRoot(from, fileSlug)),
      privateCommentsFile(fileRoot(to, fileSlug)),
    ).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error
    })
  }
  for (const { path: relative, kind } of tree) {
    if (kind !== 'file') continue
    const [before, after] = await Promise.all([
      digest(path.join(from, relative)),
      digest(path.join(to, relative), true),
    ])
    if (before !== after) throw new CanvasMoveError(CHANGED)
  }
  const paths = (entries: readonly TreeEntry[]) =>
    entries
      .flatMap(({ path: relative }) => (relative === SETTINGS_FILE ? [] : [relative]))
      .join('\n')
  if (paths(await treeOf(from, to)) !== paths(tree)) throw new CanvasMoveError(CHANGED)
}

const CHANGED = 'The canvas changed while it was being copied, so it is where it was. Try again.'

/** A file's hash; `flush` makes sure it is on the disk, as the original is deleted next. */
async function digest(file: string, flush = false): Promise<string> {
  if (flush) {
    const handle = await open(file, 'r+').catch(() => undefined)
    await handle?.sync().catch(() => {})
    await handle?.close()
  }
  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
}

const fileRoot = (root: string, fileSlug: string) => path.join(root, FILES_FOLDER, fileSlug)

/** Where the comments of review links of a canvas file are, by the file's folder. */
export const privateCommentsFile = (root: string) =>
  path.join(canvasHome(), 'review-comments', `${canvasKey(root)}.json`)

async function dropPrivateComments(root: string, slugs: readonly string[]): Promise<void> {
  for (const fileSlug of slugs) {
    await rm(privateCommentsFile(fileRoot(root, fileSlug)), { force: true })
  }
}

/** What a canvas in the project leaves out of Git: it only matters on this machine. */
const IGNORE = `${EXPORTS_FOLDER}/\n${TRASH_FOLDER}/\n${SETTINGS_FILE}\n`

async function ignoreLocalFiles(root: string): Promise<void> {
  await writeFile(path.join(root, '.gitignore'), IGNORE, { flag: 'wx' }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'EEXIST') throw error
    },
  )
}

async function removeIgnore(root: string): Promise<void> {
  const file = path.join(root, '.gitignore')
  if ((await readFile(file, 'utf8').catch(() => '')) === IGNORE) await rm(file, { force: true })
}

function assertInside(project: string, folder: string): void {
  if (!canonical(folder).startsWith(canonical(project) + path.sep)) {
    throw new OutsideProjectError(`${folder} leads out of the project through a link.`)
  }
}
