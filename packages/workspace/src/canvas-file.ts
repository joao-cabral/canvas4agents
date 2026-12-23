/// <reference types="node" />
import { createHash, randomBytes } from 'node:crypto'
import { readdir, readFile, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
  type ArrangeMove,
  type ArrangePlace,
  arrange,
  cleanCaption,
  cleanRow,
  contentVersion,
  type DocumentStore,
  type EditedBy,
  isPlatform,
  type LiveComment,
  layoutVersion,
  PLATFORM_NAMES,
  type Platform,
  type PutResult,
  replySavedComment,
  type ScreenSync,
  type ScreenVersion,
  type StoredDocument,
  screenOf,
  syncScreen,
  takeScreenPlace,
  toLiveComments,
  validColumn,
  withSync,
} from 'canvas4agents/agent'
import { ensureFolder } from './canvas-home.js'
import { CanvasPlace, FILES_FOLDER, privateCommentsFile } from './place.js'
import { Trash, type TrashItem } from './trash.js'

// One canvas file: its artboards as HTML files in a folder, a manifest with names, groups, order
// and widths, and the comments people pinned. A project folder holds several (`project.ts`).

/** The canvas manifest, inside the file's folder: names, groups, order and widths. */
export const MANIFEST = 'canvas.json'

/** Comments people pinned in the editor, as the editor saved them, inside the file's folder. */
export const COMMENTS = 'comments.json'

/** One artboard: a self-contained HTML document in `<folder>/<id>.html`. */
export interface Artboard {
  /** File name without `.html`; `<folder>/<name>` for files of the old board layout. */
  readonly id: string
  readonly name: string
  /** Artboards created together (variations) share a group and sit next to each other. */
  readonly group?: string
  /** Desktop width in px; the canvas default (1280) without it. */
  readonly width?: number
  /**
   * Its row in the file's layout (rows go top to bottom in the order their first artboard
   * appears); without it, the unnamed row. See `layoutRows` in `canvas4agents/agent`.
   */
  readonly row?: string
  /** The column it is anchored to in its row (1-based), when not just after the previous one. */
  readonly column?: number
  /** A sentence or two shown with its name: what this proposal changes. */
  readonly caption?: string
  /** Id of the artboard it is a proposal for: that one shows as the current design. */
  readonly basedOn?: string
  /** The platform it is drawn for. */
  readonly platform?: Platform
  /** The screen's name, shared by its versions for other platforms (`screensOf`). */
  readonly screen?: string
  /** The version it had when they last agreed; another one: it changed since. */
  readonly synced?: string
  /** The changed versions of the screen it is up to date with, by artboard id. */
  readonly matches?: Readonly<Record<string, string>>
  readonly createdAt: number
}

export interface ArtboardInput {
  readonly name: string
  readonly html: string
  readonly width?: number
  /** A sentence or two shown with its name: what this proposal changes. */
  readonly caption?: string
  /** Id of the artboard it is a proposal for: that one shows as the current design. */
  readonly basedOn?: string
  /** The platform it is drawn for. */
  readonly platform?: Platform
}

/**
 * What an editor sees of an artboard: its manifest entry, the version of its file, when the file
 * last changed (ms) and who wrote that version (as far as this process saw: else `human`).
 */
export interface ArtboardState extends Artboard {
  readonly version: string
  readonly updatedAt: number
  readonly editedBy: EditedBy
}

/** Lowercase letters, digits and dashes, so a name is safe as a file name. */
export function slug(text: string, fallback = 'artboard'): string {
  const value = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
    .replace(/-$/, '')
  return value || fallback
}

/** A file name segment: no leading dot (hidden and temporary files), no separators. */
const SEGMENT = '[A-Za-z0-9_][A-Za-z0-9._-]{0,99}'
const ID_PATTERN = new RegExp(`^${SEGMENT}(/${SEGMENT})?$`)

/** Whether `id` names an artboard file inside a file's folder (one folder level at most). */
export function isArtboardId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    ID_PATTERN.test(id) &&
    !id.split('/').some((part) => part.endsWith('.'))
  )
}

/** A stable short id for a project folder, for URLs. */
export function canvasKey(directory: string): string {
  return createHash('sha256').update(path.resolve(directory)).digest('hex').slice(0, 12)
}

/** A readable group name for a folder of the old layout, whose names ended in a base-36 time. */
export function legacyGroupName(folder: string): string {
  const base = folder.replace(/-[0-9a-z]{8}$/, '').replace(/-/g, ' ')
  return base.charAt(0).toUpperCase() + base.slice(1)
}

/** Reads the manifest's artboards, dropping entries that are not valid. */
export function parseManifest(raw: unknown): Artboard[] {
  const list =
    raw !== null &&
    typeof raw === 'object' &&
    Array.isArray((raw as { artboards?: unknown }).artboards)
      ? (raw as { artboards: unknown[] }).artboards
      : []
  const seen = new Set<string>()
  const artboards: Artboard[] = []
  for (const entry of list) {
    if (entry === null || typeof entry !== 'object') continue
    const { id, name, group, width, row, column, caption, basedOn, createdAt } = entry as Record<
      string,
      unknown
    >
    const { platform, screen, synced, matches } = entry as Record<string, unknown>
    if (!isArtboardId(id) || seen.has(id.toLowerCase())) continue
    seen.add(id.toLowerCase())
    artboards.push({
      id,
      name: typeof name === 'string' && name.trim() ? name.trim() : id,
      ...(typeof group === 'string' && group.trim() ? { group: group.trim() } : {}),
      ...(validWidth(width) ? { width } : {}),
      ...(cleanRow(row) ? { row: cleanRow(row) } : {}),
      ...(validColumn(column) && column > 1 ? { column } : {}),
      ...(cleanCaption(caption) ? { caption: cleanCaption(caption) } : {}),
      ...(isArtboardId(basedOn) && basedOn !== id ? { basedOn } : {}),
      ...(isPlatform(platform) ? { platform } : {}),
      ...(isPlatform(platform) && typeof screen === 'string' && screen.trim()
        ? { screen: screen.trim() }
        : {}),
      ...(typeof synced === 'string' && synced ? { synced } : {}),
      ...(versionMap(matches) ? { matches: versionMap(matches) } : {}),
      createdAt: typeof createdAt === 'number' && Number.isFinite(createdAt) ? createdAt : 0,
    })
  }
  return artboards
}

/** Versions by artboard id, as a manifest keeps them; none when empty. */
function versionMap(value: unknown): Record<string, string> | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const entries = Object.entries(value).filter(
    ([id, version]) => isArtboardId(id) && typeof version === 'string',
  )
  return entries.length ? Object.fromEntries(entries) : undefined
}

/** Artboard widths the canvas can show. */
export function validWidth(width: unknown): width is number {
  return typeof width === 'number' && Number.isInteger(width) && width >= 240 && width <= 3840
}

interface FileInfo {
  readonly mtimeMs: number
  readonly size: number
  readonly version: string
}

/** A stable short id for one canvas file of a project folder, for URLs and live collections. */
export function fileKey(directory: string, file: string): string {
  return createHash('sha256')
    .update(`${path.resolve(directory)}\0${file}`)
    .digest('hex')
    .slice(0, 12)
}

/**
 * One canvas file: artboard files in a folder plus the manifest. Files are the source of truth
 * while no editor is connected; with an editor live, the editor is, and it saves its HTML here.
 */
export class CanvasFile {
  readonly key: string
  readonly directory: string
  /** The project folder's name. */
  readonly name: string
  /** The file's slug (its folder name under `<folder>/files/`). */
  readonly slug: string
  /** The canvas file's name, as the user sees it (set by its project). */
  fileName: string
  #artboards: Artboard[] = []
  readonly #files = new Map<string, FileInfo>()
  /** Version each file had after an agent wrote it: any other version was a person's edit. */
  readonly #agentVersions = new Map<string, string>()
  readonly #place: CanvasPlace
  /** Its folder in the canvas folder: `''` when it stands alone. */
  readonly #inside: string
  /** Counts the changes made here: what was read before one is not kept after it. */
  #changes = 0
  #syncing: Promise<void> | undefined
  #syncedAt = 0
  /** What `keep` removes, for `restore`. */
  readonly trash: Trash

  /**
   * `folder` is the artboards' folder relative to `directory`. Without `file` the canvas stands
   * alone and its key is the folder's (tests, scripts). `trash` defaults to `<folder>/.trash`.
   * `place` is the canvas folder of its project, which may move: `folder` is not used then.
   */
  constructor(
    directory: string,
    folder: string,
    file?: { slug: string; name: string; trash?: Trash; place?: CanvasPlace },
  ) {
    this.directory = directory
    this.#place = file?.place ?? new CanvasPlace(path.resolve(directory, folder), { folder: '' })
    this.#inside = file?.place ? path.join(FILES_FOLDER, file.slug) : ''
    this.key = file ? fileKey(directory, file.slug) : canvasKey(directory)
    this.name = path.basename(directory) || directory
    this.slug = file?.slug ?? 'main'
    this.fileName = file?.name ?? 'Main'
    this.trash = file?.trash ?? new Trash(() => path.join(this.root, '.trash'))
  }

  /** The folder of the artboard files, absolute. It changes when the canvas moves. */
  get root(): string {
    return path.join(this.#place.root, this.#inside)
  }

  /** Where {@link root} was before the canvas moved, the latest first. */
  get formerRoots(): string[] {
    return this.#place.formerRoots.map((root) => path.join(root, this.#inside))
  }

  list(): readonly Artboard[] {
    return this.#artboards
  }

  get(id: string): Artboard | undefined {
    return this.#artboards.find((artboard) => artboard.id === id)
  }

  /** The artboards with the version of their files, as an editor polls them. */
  async state(): Promise<ArtboardState[]> {
    await this.sync()
    return this.#steady(async () => {
      const states: ArtboardState[] = []
      for (const artboard of this.#artboards) {
        const info = await this.#info(artboard.id)
        if (!info) continue
        states.push({
          ...artboard,
          version: info.version,
          updatedAt: Math.round(info.mtimeMs),
          editedBy: this.#agentVersions.get(artboard.id) === info.version ? 'agent' : 'human',
        })
      }
      return states
    })
  }

  /**
   * Reads the manifest and the folder again: manifest entries whose file is gone are dropped, and
   * HTML files the manifest does not list (dropped in by hand, or boards of the old
   * `<board>/<variation>.html` layout, one group per board) are added after the listed ones.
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
    const changes = this.#changes
    const artboards = await this.#steady(() => this.#scan())
    if (changes === this.#changes) this.#artboards = artboards
  }

  async #scan(): Promise<Artboard[]> {
    let manifest: Artboard[] = []
    try {
      manifest = parseManifest(JSON.parse(await readFile(path.join(this.root, MANIFEST), 'utf8')))
    } catch {}
    const found = new Map<string, string | undefined>()
    const entries = await readdir(this.root, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.html')) {
        const id = entry.name.slice(0, -5)
        if (isArtboardId(id)) found.set(id, undefined)
      } else if (entry.isDirectory() && isArtboardId(entry.name)) {
        const files = await readdir(path.join(this.root, entry.name)).catch(() => [] as string[])
        for (const file of files) {
          const id = `${entry.name}/${file.slice(0, -5)}`
          if (file.endsWith('.html') && isArtboardId(id)) {
            found.set(id, legacyGroupName(entry.name))
          }
        }
      }
    }
    const listed = manifest.filter((artboard) => found.has(artboard.id))
    const known = new Set(listed.map((artboard) => artboard.id))
    const extra: Artboard[] = []
    for (const [id, group] of found) {
      if (known.has(id)) continue
      const createdAt = (await stat(this.#file(id)).catch(() => undefined))?.mtimeMs ?? 0
      const name = id.includes('/') ? (id.split('/')[1] ?? id) : id
      extra.push({ id, name, ...(group ? { group } : {}), createdAt })
    }
    extra.sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || a.id.localeCompare(b.id))
    for (const id of this.#files.keys()) if (!found.has(id)) this.#files.delete(id)
    return [...listed, ...extra]
  }

  /** Reads again when the canvas moved to another folder meanwhile. */
  async #steady<T>(read: () => Promise<T>): Promise<T> {
    for (;;) {
      const { root } = this
      const value = await read()
      this.#place.refresh()
      if (this.root === root) return value
    }
  }

  /**
   * One change at a time, in any process: `task` gets the artboards as they are on disk now, and
   * gives the list to save, if any, to `save`.
   */
  #change<T>(
    task: (list: Artboard[], save: (list: Artboard[]) => Promise<void>) => Promise<T>,
  ): Promise<T> {
    return this.#place.change(async () => {
      const list = await this.#scan()
      this.#changes++
      this.#artboards = list
      try {
        return await task(list, async (next) => {
          this.#artboards = next
          await this.#saveManifest(next)
        })
      } finally {
        this.#changes++
      }
    })
  }

  /** When an artboard file last changed (ms), 0 without artboards. */
  async lastChange(): Promise<number> {
    await this.sync()
    let last = 0
    for (const artboard of this.#artboards) {
      const mtime = (await stat(this.#file(artboard.id)).catch(() => undefined))?.mtimeMs ?? 0
      last = Math.max(last, mtime)
    }
    return last
  }

  /** Whether the file has any artboard. */
  async exists(): Promise<boolean> {
    await this.sync(0)
    return this.#artboards.length > 0
  }

  /** The artboard's HTML and version, or undefined when it is unknown. */
  async read(id: string): Promise<StoredDocument | undefined> {
    const artboard = this.get(id)
    if (!artboard) return undefined
    const html = await this.#steady(() => readFile(this.#file(id), 'utf8').catch(() => undefined))
    if (html === undefined) return undefined
    const version = contentVersion(html)
    return {
      id,
      name: label(artboard),
      html,
      version,
      editedBy: this.#agentVersions.get(id) === version ? 'agent' : 'human',
    }
  }

  /**
   * Writes new artboards and lists them after the others (or right after `after`, in its row, or
   * at `place` in the layout), in order. Several artboards made together share `group`
   * (variations); ids come from the group and the names. `editedBy` is who made them: an agent,
   * or a person in an editor. A `place` the layout does not have throws an `ArrangeError` before
   * anything is written.
   *
   * `screen` names a screen made in several versions, one input per platform; `versionOf` is an
   * artboard the inputs are other versions of (`currentPlatform`: its own, when it has none yet).
   * A proposal for a design (`basedOn`) is for the design's platform.
   */
  async create(
    inputs: readonly ArtboardInput[],
    group?: string,
    now = Date.now(),
    options: {
      after?: string
      place?: ArrangePlace
      editedBy?: EditedBy
      screen?: string
      versionOf?: string
      currentPlatform?: Platform
    } = {},
  ): Promise<Artboard[]> {
    return this.#change(async (listed, save) => {
      const joined = options.versionOf
        ? await this.#joinScreen(listed, options.versionOf, inputs, options.currentPlatform)
        : undefined
      const before = joined?.list ?? listed
      const screen =
        joined?.screen ?? (options.screen ? freeScreenName(listed, options.screen) : undefined)
      const taken = new Set(before.map((artboard) => artboard.id.toLowerCase()))
      const created: Artboard[] = []
      const next = options.after ?? options.versionOf
      const after = next ? before.find((artboard) => artboard.id === next) : undefined
      for (const [index, input] of inputs.entries()) {
        const base = slug(group ? `${group} ${input.name}` : input.name, `artboard-${index + 1}`)
        let id = base
        for (let count = 2; taken.has(id.toLowerCase()); count++) id = `${base}-${count}`
        taken.add(id.toLowerCase())
        const current = before.find((artboard) => artboard.id === input.basedOn)
        const platform = input.platform ?? current?.platform
        created.push({
          id,
          name: input.name.trim() || id,
          ...(group?.trim() ? { group: group.trim() } : {}),
          ...(validWidth(input.width) ? { width: input.width } : {}),
          ...(after?.row ? { row: after.row } : {}),
          ...(cleanCaption(input.caption) ? { caption: cleanCaption(input.caption) } : {}),
          ...(isArtboardId(input.basedOn) ? { basedOn: input.basedOn } : {}),
          ...(platform ? { platform } : {}),
          ...(screen && platform
            ? {
                screen,
                synced: contentVersion(input.html),
                ...(joined?.matches ? { matches: joined.matches } : {}),
              }
            : {}),
          createdAt: now,
        })
      }
      const at = after ? before.indexOf(after) : -1
      let list =
        at < 0
          ? [...before, ...created]
          : [...before.slice(0, at + 1), ...created, ...before.slice(at + 1)]
      if (options.place) {
        list = arrange(list, [
          { op: 'move', artboards: created.map((artboard) => artboard.id), ...options.place },
        ])
      } else if (screen || after?.screen) {
        // Nothing goes between the versions of a screen.
        list = arrange(list, [])
      }
      for (const [index, artboard] of created.entries()) {
        const html = inputs[index]?.html ?? ''
        await atomicWrite(this.#file(artboard.id), html)
        if (options.editedBy !== 'human') this.#agentVersions.set(artboard.id, contentVersion(html))
      }
      await save(list)
      const placed = new Map(list.map((artboard) => [artboard.id, artboard]))
      return created.map((artboard) => placed.get(artboard.id) ?? artboard)
    })
  }

  /** The list with `id` ready to get other versions, the screen's name and what they start from. */
  async #joinScreen(
    list: readonly Artboard[],
    id: string,
    inputs: readonly ArtboardInput[],
    currentPlatform?: Platform,
  ): Promise<{ list: Artboard[]; screen: string; matches?: Record<string, string> }> {
    const target = list.find((artboard) => artboard.id === id)
    if (!target) throw new Error(`No artboard "${id}" in this file to make a version of.`)
    const platform = target.platform ?? currentPlatform
    if (!platform) {
      throw new Error(
        `"${target.name}" has no platform yet: pass \`currentPlatform\`, the one it is drawn for.`,
      )
    }
    const members = screenOf(list, id)?.members ?? [{ ...target, platform }]
    for (const input of inputs) {
      const same = members.find((member) => member.platform === input.platform)
      if (!input.platform) throw new Error(`"${input.name}" needs its \`platform\`.`)
      if (same) {
        throw new Error(
          `"${target.name}" already has its ${PLATFORM_NAMES[input.platform]} version: "${same.id}". Change that one instead.`,
        )
      }
    }
    const version = (await this.read(id))?.version
    const screen =
      members.length > 1 && target.screen ? target.screen : freeScreenName(list, target.name)
    const joined: Artboard =
      members.length > 1
        ? target
        : withSync({ ...target, platform, screen }, version ? { synced: version } : {})
    // New versions are made from the target as it is: they have its open change.
    const changed = version !== undefined && joined.synced !== version
    return {
      list: list.map((artboard) => (artboard === target ? joined : artboard)),
      screen,
      ...(changed ? { matches: { [id]: version } } : {}),
    }
  }

  /**
   * `ids` are up to date with the other versions of their screen (`syncScreen` in
   * `canvas4agents/agent`); default: all of them, so the screen agrees as it is. `versions` are the
   * artboards' versions to go by (a live editor's, maybe not saved yet); default: the files'.
   * `false` when `id` has no other version.
   */
  async syncScreen(
    id: string,
    options: { ids?: readonly string[]; versions?: Readonly<Record<string, string>> } = {},
  ): Promise<boolean> {
    return this.#change(async (before, save) => {
      const members = screenOf(before, id)?.members
      if (!members) return false
      const versions: ScreenVersion[] = []
      for (const member of members) {
        const version = options.versions?.[member.id] ?? (await this.read(member.id))?.version
        if (version) versions.push({ ...member, version })
      }
      const next: Map<string, ScreenSync> = syncScreen(
        versions,
        options.ids ?? versions.map((member) => member.id),
      )
      await save(
        before.map((entry) => {
          const sync = next.get(entry.id)
          return sync ? withSync(entry, sync) : entry
        }),
      )
      return true
    })
  }

  /** A short hash of the layout (order, rows, columns), for `arrange`'s version check. */
  layoutVersion(): string {
    return layoutVersion(this.#artboards)
  }

  /**
   * Moves artboards and rows of the layout (`arrange` in `canvas4agents/agent`); their files stay
   * as they are. With `baseVersion`, only while the layout is still at that version: otherwise
   * nothing moves and `ok` is false. A move the layout cannot make throws an `ArrangeError`.
   */
  async arrange(
    moves: readonly ArrangeMove[],
    options: { baseVersion?: string } = {},
  ): Promise<{ ok: boolean; version: string; artboards: readonly Artboard[] }> {
    return this.#change(async (before, save) => {
      const current = layoutVersion(before)
      if (options.baseVersion !== undefined && options.baseVersion !== current) {
        return { ok: false, version: current, artboards: before }
      }
      const artboards = arrange(before, moves)
      await save(artboards)
      return { ok: true, version: layoutVersion(artboards), artboards }
    })
  }

  /**
   * Writes an artboard's HTML. With `baseVersion`, only when the file is still at that version
   * or at one of `accept` (versions the writer already has); HTML equal to the file's is a
   * success without a write.
   */
  async write(
    id: string,
    html: string,
    options: { baseVersion?: string; accept?: readonly string[]; editedBy: EditedBy },
  ): Promise<PutResult> {
    return this.#change(async () => {
      const current = await this.read(id)
      if (!current) return { ok: false }
      const version = contentVersion(html)
      if (current.version === version) return { ok: true, version }
      const { baseVersion, accept = [] } = options
      if (
        baseVersion !== undefined &&
        current.version !== baseVersion &&
        !accept.includes(current.version)
      ) {
        return { ok: false, current }
      }
      await atomicWrite(this.#file(id), html)
      if (options.editedBy === 'agent') this.#agentVersions.set(id, version)
      else this.#agentVersions.delete(id)
      return { ok: true, version }
    })
  }

  /** Renames an artboard in the manifest; its id and file stay. */
  async rename(id: string, name: string): Promise<Artboard | undefined> {
    return this.#change(async (before, save) => {
      const trimmed = name.trim()
      const index = before.findIndex((artboard) => artboard.id === id)
      const current = before[index]
      if (!current || !trimmed) return undefined
      const renamed = { ...current, name: trimmed }
      await save(before.map((artboard, at) => (at === index ? renamed : artboard)))
      return renamed
    })
  }

  /** Changes an artboard's caption in the manifest; an empty one removes it. */
  async setCaption(id: string, caption: string): Promise<Artboard | undefined> {
    return this.#change(async (before, save) => {
      const current = before.find((artboard) => artboard.id === id)
      if (!current) return undefined
      const { caption: _old, ...rest } = current
      const text = cleanCaption(caption)
      const changed = text ? { ...rest, caption: text } : rest
      await save(before.map((artboard) => (artboard === current ? changed : artboard)))
      return changed
    })
  }

  /** Deletes an artboard's file and its manifest entry. */
  async remove(id: string): Promise<boolean> {
    return this.#change(async (before, save) => {
      if (!before.some((artboard) => artboard.id === id)) return false
      await this.#delete(id)
      await save(before.filter((artboard) => artboard.id !== id))
      return true
    })
  }

  async #delete(id: string): Promise<void> {
    await rm(this.#file(id), { force: true })
    if (id.includes('/')) await rmdir(path.dirname(this.#file(id))).catch(() => {})
    this.#files.delete(id)
    this.#agentVersions.delete(id)
  }

  /**
   * "Keep this" on a proposal: removes the other artboards of its group and keeps them in the
   * trash, so `restore` with the answered `trash` id puts them back. The current design it was
   * made for (`basedOn`) stays, unless `replaceCurrent`; the choice is made, so the kept one is no
   * longer a proposal for it. The screen's versions for other platforms always stay; when
   * the kept one replaces the current design, it takes its place among them.
   */
  async keep(id: string, options: { replaceCurrent?: boolean } = {}): Promise<KeepResult> {
    return this.#change(async (list, save) => {
      const kept = list.find((artboard) => artboard.id === id)
      if (!kept?.group) return { ok: false, error: 'not_a_proposal' }
      const siblings = list.filter(
        (artboard) =>
          artboard.group === kept.group &&
          artboard.id !== kept.id &&
          artboard.id !== kept.basedOn &&
          samePlatform(artboard, kept),
      )
      if (!siblings.length) return { ok: false, error: 'no_other_proposal' }
      const replaced =
        options.replaceCurrent && kept.basedOn
          ? list.find((artboard) => artboard.id === kept.basedOn)
          : undefined
      const items: TrashItem[] = []
      for (const artboard of [...siblings, ...(replaced ? [replaced] : [])]) {
        const document = await this.read(artboard.id)
        if (!document) continue
        items.push({ artboard, html: document.html, index: list.indexOf(artboard) })
      }
      // Kept in the trash first: a crash in between loses nothing.
      const trash = await this.trash.put(this.slug, items, {
        ...(kept.basedOn
          ? {
              kept: {
                id: kept.id,
                basedOn: kept.basedOn,
                ...(replaced?.screen ? { was: { artboard: kept, index: list.indexOf(kept) } } : {}),
              },
            }
          : {}),
      })
      const gone = items.map(({ artboard }) => artboard)
      for (const artboard of gone) await this.#delete(artboard.id)
      const { basedOn: _basedOn, ...settled } = kept
      const left = list.filter((artboard) => artboard === replaced || !gone.includes(artboard))
      const next = replaced?.screen
        ? takeScreenPlace<Artboard>(left, settled, replaced)
        : left.flatMap((artboard) =>
            artboard === replaced ? [] : [artboard === kept ? settled : artboard],
          )
      await save(next)
      return {
        ok: true,
        kept: next.find((artboard) => artboard.id === kept.id) ?? settled,
        removed: gone.filter((artboard) => artboard !== replaced),
        ...(replaced ? { replaced } : {}),
        trash,
      }
    })
  }

  /**
   * Undo of a `keep`: puts its artboards back where they were. `undefined` when the trash has
   * nothing under that id for this file.
   */
  async restore(trash: string): Promise<string[] | undefined> {
    return this.#change(async (before, save) => {
      const entry = await this.trash.take(trash, this.slug)
      if (!entry) return undefined
      const { kept } = entry
      if (kept?.was) {
        // It leaves the screen and goes back among the others, which return with it.
        const { artboard: was, index } = kept.was
        const now = before.some((artboard) => artboard.id === was.id)
        const list = before.filter((artboard) => artboard.id !== was.id)
        const html = now ? (await this.read(was.id))?.html : undefined
        const items = html === undefined ? [] : [{ artboard: was, html, index }]
        const restored = await this.#restore([...entry.items, ...items], list, save)
        return restored.filter((id) => id !== was.id)
      }
      const list = before.map((artboard) =>
        kept && artboard.id === kept.id && !artboard.basedOn
          ? { ...artboard, basedOn: kept.basedOn }
          : artboard,
      )
      return this.#restore(entry.items, list, save)
    })
  }

  /**
   * Puts deleted artboards back (an undo): each file at its old id and its manifest entry at its
   * old index. Ids taken in the meantime are skipped; returns the ids restored.
   */
  async restoreArtboards(items: readonly TrashItem[]): Promise<string[]> {
    return this.#change((before, save) => this.#restore(items, before, save))
  }

  async #restore(
    items: readonly TrashItem[],
    before: readonly Artboard[],
    save: (list: Artboard[]) => Promise<void>,
  ): Promise<string[]> {
    const restored: string[] = []
    const list = [...before]
    for (const item of [...items].sort((a, b) => a.index - b.index)) {
      const id = item.artboard.id
      if (list.some((artboard) => artboard.id.toLowerCase() === id.toLowerCase())) continue
      await atomicWrite(this.#file(id), item.html)
      list.splice(Math.min(item.index, list.length), 0, item.artboard)
      restored.push(id)
    }
    await save(list)
    return restored
  }

  /**
   * The comments the editor saved, as it saved them (`CanvasComment[]` for canvas4agents/react),
   * with those of review links, which are kept outside the project ({@link privateComments}).
   */
  async comments(): Promise<unknown[]> {
    const read = async (file: string) => parseComments(await readText(file).catch(() => undefined))
    return this.#steady(async () =>
      joinComments(
        await read(this.#commentsFile).catch(() => []),
        await read(this.privateComments).catch(() => []),
      ),
    )
  }

  /**
   * Where the comments that came from review links are kept, readable by this person only: other
   * people wrote them, and a project's folder is often published. Named after the canvas's own
   * folder, as the links are.
   */
  get privateComments(): string {
    return privateCommentsFile(this.root)
  }

  get #commentsFile(): string {
    return path.join(this.root, COMMENTS)
  }

  /**
   * A short hash of the saved comments: it changes whenever they do (the agent's reply, another
   * page's save), so a page can read them again only then. `''` without comments.
   */
  async commentsVersion(): Promise<string> {
    return (await this.commentsSummary()).version
  }

  /** {@link commentsVersion} and how many saved comments are open (not resolved), in one read. */
  async commentsSummary(): Promise<{ version: string; open: number }> {
    const texts = await this.#steady(() =>
      Promise.all(
        [this.#commentsFile, this.privateComments].map((file) =>
          readText(file).catch(() => undefined),
        ),
      ),
    )
    if (texts.every((text) => text === undefined)) return { version: '', open: 0 }
    const [own = [], fromLinks = []] = texts.map((text) => {
      try {
        return parseComments(text)
      } catch {
        return []
      }
    })
    return {
      version: createHash('sha1').update(texts.join('\0')).digest('hex').slice(0, 12),
      open: toLiveComments(joinComments(own, fromLinks)).filter((comment) => !comment.resolved)
        .length,
    }
  }

  /** The saved comments as an agent reads them (`toLiveComments`), qualified by this file. */
  async liveComments(): Promise<LiveComment[]> {
    return toLiveComments(await this.comments(), { collection: this.slug })
  }

  /**
   * Adds the assistant's reply to a saved comment (when no editor shows the file); `false` when
   * the file has no such comment.
   */
  async replyComment(commentId: string, body: string): Promise<boolean> {
    let found = false
    await this.updateComments((saved) => {
      const next = replySavedComment(saved, commentId, body)
      found = Boolean(next)
      return next ?? saved
    })
    return found
  }

  async saveComments(comments: readonly unknown[]): Promise<void> {
    await this.updateComments(() => comments)
  }

  /**
   * Changes the saved comments from what they are now, with no other change in between. A file
   * that cannot be read rejects: it is not an empty list.
   */
  async updateComments(change: (saved: unknown[]) => readonly unknown[]): Promise<void> {
    await this.#place.change(async () => {
      const ownBefore = await readText(this.#commentsFile)
      const linksBefore = await readText(this.privateComments)
      const next = change(joinComments(parseComments(ownBefore), parseComments(linksBefore)))
      // The private one first: a comment that moves there is never in neither.
      await writeComments(this.privateComments, linksBefore, next.filter(fromReviewLink), 0o600)
      await writeComments(
        this.#commentsFile,
        ownBefore,
        next.filter((comment) => !fromReviewLink(comment)),
      )
    })
  }

  /** The artboard files as a canvas4agents {@link DocumentStore}, for the agent contract. */
  store(): DocumentStore {
    return {
      list: async () => {
        await this.sync()
        const documents = await Promise.all(
          this.#artboards.map((artboard) => this.read(artboard.id)),
        )
        return documents
          .filter((document): document is StoredDocument => Boolean(document))
          .map(({ html, ...info }) => ({ ...info, bytes: html.length }))
      },
      get: async (id) => {
        await this.sync()
        return this.read(id)
      },
      put: (id, html, { baseVersion, editedBy }) => this.write(id, html, { baseVersion, editedBy }),
    }
  }

  #file(id: string): string {
    return path.join(this.root, `${id}.html`)
  }

  async #info(id: string): Promise<FileInfo | undefined> {
    const stats = await stat(this.#file(id)).catch(() => undefined)
    if (!stats) return undefined
    const cached = this.#files.get(id)
    if (cached && cached.mtimeMs === stats.mtimeMs && cached.size === stats.size) return cached
    const html = await readFile(this.#file(id), 'utf8').catch(() => undefined)
    if (html === undefined) return undefined
    const info = { mtimeMs: stats.mtimeMs, size: stats.size, version: contentVersion(html) }
    this.#files.set(id, info)
    return info
  }

  async #saveManifest(artboards: readonly Artboard[]): Promise<void> {
    const body = { version: 1, artboards }
    await atomicWrite(path.join(this.root, MANIFEST), `${JSON.stringify(body, null, 2)}\n`)
  }
}

export type KeepResult =
  | {
      ok: true
      kept: Artboard
      /** The other proposals. */
      removed: Artboard[]
      /** The current design, when the kept one replaced it. */
      replaced?: Artboard
      trash: string
    }
  | { ok: false; error: 'not_a_proposal' | 'no_other_proposal' }

/** Whether a saved comment came from a review link, its link still on or not. */
function fromReviewLink(comment: unknown): boolean {
  const entry = comment as { review?: unknown; fromReviewLink?: unknown } | null
  return Boolean(entry?.review) || entry?.fromReviewLink === true
}

/** A file's text; `undefined` when there is none. */
async function readText(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

function parseComments(text: string | undefined): unknown[] {
  const value: unknown = text === undefined ? [] : JSON.parse(text)
  return Array.isArray(value) ? value : []
}

/** Both lists; one still in the project from before is given once, as the private file has it. */
function joinComments(own: readonly unknown[], fromLinks: readonly unknown[]): unknown[] {
  const idOf = (comment: unknown) => (comment as { id?: unknown } | null)?.id
  const known = new Set(fromLinks.map(idOf))
  return [
    ...own.filter((comment) => !fromReviewLink(comment) || !known.has(idOf(comment))),
    ...fromLinks,
  ]
}

async function writeComments(
  file: string,
  before: string | undefined,
  comments: readonly unknown[],
  mode?: number,
): Promise<void> {
  const text = `${JSON.stringify(comments, null, 2)}\n`
  if (text === before || (before === undefined && !comments.length)) return
  await atomicWrite(file, text, mode)
}

/** Two artboards are never proposals of the same thing when each is for its own platform. */
const samePlatform = (a: Artboard, b: Artboard) =>
  !a.platform || !b.platform || a.platform === b.platform

/** `name` for a new screen: with a number when another one has it already. */
function freeScreenName(list: readonly Artboard[], name: string): string {
  const base = name.trim()
  let free = base
  for (let count = 2; list.some((artboard) => artboard.screen === free); count++) {
    free = `${base} ${count}`
  }
  return free
}

/** The name an artboard shows: its group and name. */
export function label(artboard: Pick<Artboard, 'name' | 'group'>): string {
  return artboard.group ? `${artboard.group} · ${artboard.name}` : artboard.name
}

/**
 * Writes to a temporary file renamed over the target, so a reader never sees half a file. `mode`
 * is the file's permissions.
 */
export async function atomicWrite(
  file: string,
  text: string | Uint8Array,
  mode?: number,
): Promise<void> {
  await ensureFolder(path.dirname(file))
  const temporary = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${randomBytes(6).toString('hex')}.tmp`,
  )
  try {
    await writeFile(temporary, text, {
      ...(typeof text === 'string' ? { encoding: 'utf8' as const } : {}),
      ...(mode === undefined ? {} : { mode }),
    })
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}
