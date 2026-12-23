import type { ArrangeMove, ArrangePlace } from '../arrange.js'
import type { CollectionStore } from '../collections.js'
import type { DesignContext } from '../design-brief.js'
import type {
  LiveCapabilities,
  LiveCapture,
  LiveComment,
  LiveCorner,
  LiveCornersRequest,
  LiveExport,
  LiveExportOptions,
  LiveRect,
} from '../live.js'
import type { Platform } from '../screens.js'
import type { DocumentStore } from '../store.js'

/**
 * An artboard as the tools list it: its place in the file's order, name and group, and its row
 * and column anchor in the file's layout (`layoutRows` in `canvas4agents/agent`).
 */
export type ToolArtboard = {
  id: string
  name: string
  group?: string
  row?: string
  column?: number
  /** A sentence or two for people: what this proposal changes. */
  caption?: string
  /** Id of the artboard (same file) it is a proposal for: the current design. */
  basedOn?: string
  platform?: Platform
  /** The screen's name, shared by its versions for other platforms (`screensOf`). */
  screen?: string
  /** The version it had when they last agreed. */
  synced?: string
  /** The changed versions it is up to date with, by id. */
  matches?: Readonly<Record<string, string>>
}

/** What `ToolFile.arrange` answers: the new layout, or `conflict` when it changed since `baseVersion`. */
export type ToolArrangeResult =
  | { ok: true; artboards: readonly ToolArtboard[] }
  | { ok: false; conflict: true; artboards: readonly ToolArtboard[] }

export type ToolArtboardInput = {
  name: string
  html: string
  width?: number
  caption?: string
  /** Id in the same file. */
  basedOn?: string
  platform?: Platform
}

/**
 * One canvas file (a collection of artboards) as the tools see it. `@canvas4agents/workspace`
 * gives one per file on disk (`toolProject`); `storeProject` and `liveProject` wrap a plain store
 * or a live editor.
 */
export interface ToolFile {
  /** `[a-z0-9-]`; artboard ids are qualified with it (`<slug>:<id>`). */
  readonly slug: string
  readonly name: string
  /** `false`: ids are not qualified (a project with one unnamed file). Default `true`. */
  readonly qualified?: boolean
  /** The artboards, with their HTML and versions (the files', or the live editor's). */
  readonly store: DocumentStore
  /**
   * Its collection in the live editor, when one may show it. Default: `slug`. `null`: the
   * editor's documents without a collection.
   */
  readonly liveCollection?: string | null
  /** `store` is the live editor already (no files behind it). */
  readonly liveOnly?: boolean
  /** Where it lives, said in the create result (a folder). */
  readonly location?: string
  /** Order, names and groups. */
  artboards(): Promise<readonly ToolArtboard[]>
  /**
   * New artboards after the others (variations share `group`), or at `place` in the layout (only
   * asked of a file with `arrange`; a bad place throws an `ArrangeError` before anything is
   * written). `versions` (only asked of a file with `syncScreen`): `screen` names a screen made in
   * several versions, `versionOf` is the artboard the inputs are other versions of, for
   * `currentPlatform` when it has no platform. Without `create`, no canvas_create.
   */
  create?(
    inputs: readonly ToolArtboardInput[],
    group?: string,
    place?: ArrangePlace,
    versions?: { screen?: string; versionOf?: string; currentPlatform?: Platform },
  ): Promise<ToolArtboard[]>
  /**
   * `ids` (default: every version) are up to date with the other versions of the screen `id` is
   * in, at these versions by id (`syncScreen` in `canvas4agents/agent`). `false` when `id` has no
   * other version. Without it, the file has no screens in several versions.
   */
  syncScreen?(
    id: string,
    options: { ids?: readonly string[]; versions: Record<string, string> },
  ): Promise<boolean>
  /**
   * Moves artboards and rows of the layout (`arrange` in `canvas4agents/agent`), only when it is
   * still at `baseVersion` (`layoutVersion` of `artboards()`); a bad move throws an
   * `ArrangeError` and changes nothing. Without it, the file cannot be arranged (canvas_arrange
   * says so).
   */
  arrange?(moves: readonly ArrangeMove[], baseVersion: string): Promise<ToolArrangeResult>
  /**
   * Writes HTML without a version check, after the live editor took the write, so it survives
   * the editor closing before it saves.
   */
  save?(id: string, html: string): Promise<void>
  /**
   * Changes an artboard's caption (`''` removes it); `false` when it has no such artboard. Without
   * it, canvas_apply does not change captions.
   */
  setCaption?(id: string, caption: string): Promise<boolean>
  /** The comments saved with the file (used when no live editor shows it). */
  comments?(): Promise<LiveComment[]>
  /**
   * Adds the assistant's reply to a saved comment (used when no live editor shows the file);
   * `false` when the file has no such comment.
   */
  replyComment?(commentId: string, body: string): Promise<boolean>
}

/** The canvas files the tools work on. */
export interface ToolProject {
  /**
   * The project's key, when live editors may show several projects: the tools then take a file
   * as shown only when the editor reports this project (`LiveDocument.project`) and the file's
   * collection. Without it, the collection's slug alone decides.
   */
  readonly key?: string
  files(): Promise<readonly ToolFile[]>
  /** By slug or name (any case). */
  file(ref: string): Promise<ToolFile | undefined>
  /** A new file; without it `file` must name an existing one. */
  createFile?(name: string): Promise<ToolFile>
  /** The file to use when none is named and no live editor shows one. */
  defaultFile(): Promise<ToolFile>
  /** Remembers the file an editor should show next. */
  setOpen?(slug: string): Promise<void>
  /** `false`: no file takes new artboards (no canvas_create). Default `true`. */
  readonly canCreate?: boolean
  /** `true`: its files have `arrange` (canvas_arrange is listed). Default `false`. */
  readonly canArrange?: boolean
  /**
   * The project's design brief (`findDesignContext` in @canvas4agents/workspace). With it the tools
   * point the agent to it and canvas_design_context returns it. `extra` goes into that result as
   * is (the design skills a host found, whether its design check runs).
   */
  designContext?(): Promise<DesignContext & { extra?: Record<string, unknown> }>
  /**
   * Writes an exported file under the project folder: `path` is relative to it, with `/` between
   * folders, already checked by the tools (no `..`, not absolute); the project checks again that
   * it stays inside (links included). A file of that name is kept, and the new one gets `-2`,
   * `-3`… before the extension (`writeProjectFile` in `@canvas4agents/workspace`), unless
   * `overwrite`. Returns the path written, to show the agent. Without it, no canvas_export.
   */
  writeFile?(path: string, data: Uint8Array, options?: { overwrite?: boolean }): Promise<string>
  /**
   * Writes an exported file outside the project, where the person asked ("on my Desktop"):
   * `path` is the file, absolute or starting with `~`, its extension already checked by the
   * tools. Its folder must exist. A file there is never replaced unless `overwrite`; with
   * `numbered` the new one gets `-2`, `-3`… instead, else the write is refused (`writeFileAt` in
   * `@canvas4agents/workspace`). Returns the path written. Without it, canvas_export takes only
   * folders inside the project.
   */
  writeFileAt?(
    path: string,
    data: Uint8Array,
    options?: { overwrite?: boolean; numbered?: boolean },
  ): Promise<string>
}

/**
 * The documents open in live editors (`startLiveHub` in `@canvas4agents/mcp`): what the tools
 * need of them.
 */
export interface LiveEditors extends DocumentStore, CollectionStore {
  readonly connected: boolean
  /** Collection the editor used last shows. */
  readonly shown: string | undefined
  readonly capabilities: LiveCapabilities
  capture(
    id: string,
    options?: { rect?: LiveRect; width?: number; times?: number[] },
  ): Promise<LiveCapture>
  /** A document (or an element of it) as a PNG or SVG file; with `capabilities.export`. */
  exportArtboard?(id: string, options: LiveExportOptions): Promise<LiveExport>
  /** Corners of a page that do not follow the box around them; with `capabilities.corners`. */
  corners?(request: LiveCornersRequest & { collection?: string }): Promise<LiveCorner[]>
  comments(): LiveComment[]
  replyComment(commentId: string, body: string): Promise<boolean>
  /**
   * The same editors seen from one project: documents, comments and `shown` of editors that
   * report another project are left out (those that report none stay).
   */
  forProject?(project: string): LiveEditors
}

/**
 * A plain {@link DocumentStore} as a project of one file whose ids are not qualified (a folder of
 * HTML files, a database table). `create` makes canvas_create available.
 */
export function storeProject(
  store: DocumentStore,
  options: {
    name?: string
    slug?: string
    location?: string
    create?: ToolFile['create']
    comments?: ToolFile['comments']
    /** Where exports go (canvas_export); see {@link ToolProject.writeFile}. */
    writeFile?: ToolProject['writeFile']
    /** Exports outside the folder, where the person asked; see {@link ToolProject.writeFileAt}. */
    writeFileAt?: ToolProject['writeFileAt']
  } = {},
): ToolProject {
  const file: ToolFile = {
    slug: options.slug ?? 'main',
    name: options.name ?? 'Main',
    qualified: false,
    store,
    liveCollection: null,
    ...(options.location ? { location: options.location } : {}),
    artboards: async () =>
      (await store.list()).map((document) => ({
        id: document.id,
        name: document.name ?? document.id,
      })),
    ...(options.create ? { create: options.create } : {}),
    ...(options.comments ? { comments: options.comments } : {}),
  }
  return {
    canCreate: Boolean(options.create),
    files: async () => [file],
    file: async (ref) =>
      [file.slug, file.name.toLowerCase()].includes(ref.trim().toLowerCase()) ? file : undefined,
    defaultFile: async () => file,
    ...(options.writeFile ? { writeFile: options.writeFile } : {}),
    ...(options.writeFileAt ? { writeFileAt: options.writeFileAt } : {}),
  }
}

/**
 * The documents of live editors as a project: one file per collection the editors publish, or
 * one unnamed file for documents without a collection. Nothing to create: artboards come from
 * the editor.
 */
export function liveProject(
  live: LiveEditors,
  options: { notConnected?: string } = {},
): ToolProject {
  const notConnected =
    options.notConnected ?? 'No editor is connected: open the editor with its live session on.'
  const loose = (): ToolFile => {
    const store: DocumentStore = {
      list: async () => (await live.list()).filter((document) => !document.id.includes(':')),
      get: (id) => live.get(id),
      put: (id, html, putOptions) => live.put(id, html, putOptions),
    }
    return {
      slug: 'main',
      name: 'Main',
      qualified: false,
      liveOnly: true,
      liveCollection: null,
      store,
      artboards: async () =>
        (await store.list()).map((document) => ({
          id: document.id,
          name: document.name ?? document.id,
        })),
    }
  }
  const files = async (): Promise<ToolFile[]> => {
    if (!live.connected) throw new Error(notConnected)
    const list: ToolFile[] = []
    for (const info of await live.collections()) {
      const store = await live.collection(info.slug)
      if (!store) continue
      list.push({
        slug: info.slug,
        name: info.name,
        liveOnly: true,
        store,
        artboards: async () =>
          (await store.list()).map((document) => ({
            id: document.id,
            name: document.name ?? document.id,
          })),
      })
    }
    const plain = loose()
    if (!list.length || (await plain.store.list()).length) list.unshift(plain)
    return list
  }
  const find = async (ref: string) => {
    const wanted = ref.trim().toLowerCase()
    const list = await files()
    return (
      list.find((file) => file.slug === wanted) ??
      list.find((file) => file.name.toLowerCase() === wanted)
    )
  }
  return {
    canCreate: false,
    files,
    file: find,
    defaultFile: async () => {
      const list = await files()
      const shown = live.shown ? list.find((file) => file.slug === live.shown) : undefined
      return shown ?? (list[0] as ToolFile)
    },
  }
}
