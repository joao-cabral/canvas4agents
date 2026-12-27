/// <reference types="node" />
import { homedir } from 'node:os'
import path from 'node:path'
import {
  type CanvasFile,
  CanvasMoveError,
  COMPONENTS_FILE,
  exportDialogFolder,
  exportFileOf,
  exportFolderLeavesProject,
  isArtboardId,
  isFileSlug,
  listExports,
  listSavedExports,
  OutsideProjectError,
  type Project,
  rememberSavedExport,
  savedExportFileOf,
  saveExport,
  type Workspace,
  writeFileAt,
} from '@canvas4agents/workspace'
import { DEFAULT_MAX_INSERT_HTML } from 'canvas4agents'
import {
  type ActivityHub,
  type AgentEvent,
  type AgentStatus,
  ARRANGE_OPS,
  ArrangeError,
  type ArrangeMove,
  artboardStyles,
  type DesignFindings,
  type Draft,
  type DraftTracker,
  readComponents,
} from 'canvas4agents/agent'
import { exportFileName } from 'canvas4agents/export'
import type { CanvasComment } from 'canvas4agents/react'
import {
  BLANK_ARTBOARD,
  STUDIO_DOCUMENT_LIMIT,
  STUDIO_EXPORT_LIMIT,
  STUDIO_MESSAGE_LIMIT,
  type StudioArrangeResult,
  type StudioArtboard,
  type StudioCapture,
  type StudioComponent,
  type StudioExport,
  type StudioFile,
  type StudioKeepResult,
  type StudioPlace,
  type StudioSaveAsResult,
  type StudioSaveResult,
  type StudioShare,
  type StudioSignIn,
  type StudioState,
  type StudioUpdate,
} from '../api.js'
import { keepReviewComments } from '../review-comments.js'
import type { CaptureQueue, CaptureRequest } from './captures.js'
import { openOnThisMachine } from './opener.js'
import { ReviewError, type ReviewLinks } from './review-links.js'
import {
  DIALOG_CONFIRMS_OVERWRITE,
  type SaveDialogAnswer,
  type SaveDialogRequest,
  type SaveDialogTool,
  showSaveDialog,
  withExtension,
} from './save-dialog.js'
import { createStillFiles, type StillFile, type StillFiles } from './still-files.js'

export type StudioBackendOptions = {
  /** The projects the Studio shows (each opened with `workspace.open(directory)`). */
  workspace: Workspace
  /** The live hub's port on this machine, for the app's `useAgentSession`. */
  hubPort?: () => number | undefined
  /** Why the live hub is not running, shown by the app. */
  hubError?: () => string | undefined
  /**
   * New versions: `notice` is the one the state tells about (none once dismissed), `dismiss` the
   * `dismissUpdate` op. A host that ships the Studio gives its own version and steps.
   */
  update?: {
    notice: () => StudioUpdate | undefined
    dismiss: (version: string) => void | Promise<void>
  }
  /** Sharing files by review link (`createReviewLinks`). Off without it: no Share in the Studio. */
  review?: ReviewLinks
  /**
   * Whether the person may move the canvas between the project and their own folder on this
   * machine (`moveCanvas`). Default `true`; `false` for a server that is not on their machine.
   */
  moveCanvas?: boolean
  /**
   * Where the images of the artboards are kept (`readStill`, `saveStill`). Default: this person's
   * folder on this machine, out of the projects (`createStillFiles`); `false` keeps none.
   */
  stills?: StillFiles | false
  /** The agent's activity (the `activity` op) and how to stop it (`stop`). */
  activity?: ActivityHub
  /** Artboards being written, given with the activity. */
  drafts?: DraftTracker
  /**
   * The latest design-check findings (the canvas tools' `designFindings`): the state gives the
   * shown file's, and the Studio shows them on the artboards.
   */
  designFindings?: DesignFindings
  /** A message from the page for the host (the `message` op). */
  onMessage?: (message: Record<string, unknown>) => void
  /**
   * Captures for a page the server cannot reach (the Studio in a chat): handed out with the
   * activity, answered with the `captured` op.
   */
  captures?: CaptureQueue
  /**
   * Opening an export, or showing it in its folder, on this machine (`openExport`,
   * `revealExport`; files of the project's export folder only): `true` runs the system's opener
   * (`openOnThisMachine`); a function does it its own way. Off by default: only a server on the
   * person's own machine should open things there.
   */
  openExports?: boolean | ((file: string, how: 'open' | 'reveal') => void | Promise<void>)
  /**
   * "Save as…" of the Export menu (`saveExportAs`): `true` shows the system's save dialog on this
   * machine (`showSaveDialog`: macOS, Windows, Linux with zenity or kdialog) and writes the file
   * where the person chose; a function shows one its own way. Off by default, as for
   * {@link openExports}: only a server on the person's own machine should. Without it, or when
   * the machine has no dialog, `saveExportAs` saves in the project's export folder and says why.
   */
  saveDialog?:
    | boolean
    | ((request: SaveDialogRequest) => Promise<SaveDialogAnswer & { tool?: SaveDialogTool }>)
}

/** Why an op refused: the HTTP layer answers `400`, `403`, `404`, `409` or `413`. */
export type StudioErrorCode = 'bad_input' | 'forbidden' | 'not_found' | 'conflict' | 'too_large'

/** An op's refusal, with a short message the Studio shows as is. */
export class StudioError extends Error {
  override readonly name = 'StudioError'
  constructor(
    readonly code: StudioErrorCode,
    message: string,
  ) {
    super(message)
  }
}

/** The HTTP status of each {@link StudioErrorCode}. */
export const STUDIO_ERROR_STATUS: Readonly<Record<StudioErrorCode, number>> = {
  bad_input: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  too_large: 413,
}

/** Largest image a page sends for a capture (base64 characters, about 12 MB of PNG). */
const CAPTURE_BASE64_LIMIT = 16 * 1024 * 1024

/** The agent's activity on a project now: what the activity stream sends first. */
export type StudioActivity = {
  status: AgentStatus
  /** Artboards being written. */
  drafts: Draft[]
  /** Recent events after `since` (none without it). */
  events: AgentEvent[]
  /** Images the agent waits for (`canvas_capture`): draw them and answer with `captured`. */
  captures?: CaptureRequest[]
}

/**
 * Every op of the backend: its arguments and its result. `project` is a project key, `file` a
 * file key (a project key stands for its default file), `slug` a file's slug in its project.
 * Results are what the HTTP routes answer as JSON (`undefined` for an empty answer), except
 * `readArtboard` (`null` when the artboard is gone).
 */
export type StudioOps = {
  /**
   * The projects; `project` and `slug` pick the one shown and its file. `only`: just that project
   * (none when unknown), else the first listed; the others are not read.
   */
  state: {
    args: { project?: string | null; slug?: string | null; only?: boolean }
    result: StudioState
  }
  /** A new file: `name`, or a copy of the file `from` (a slug). */
  createFile: { args: { project: string; name?: string; from?: string }; result: StudioFile }
  renameFile: { args: { project: string; slug: string; name: string }; result: StudioFile }
  deleteFile: { args: { project: string; slug: string }; result: undefined }
  /** The file the Studio shows (the agent's default file). */
  openFile: { args: { project: string; slug: string }; result: undefined }
  readArtboard: {
    args: { file: string; id: string }
    result: { html: string; version: string } | null
  }
  /** Saves at `baseVersion`, or over a version in `seen`: never over a change not seen. */
  saveArtboard: {
    args: { file: string; id: string; html: string; baseVersion: string; seen?: readonly string[] }
    result: StudioSaveResult
  }
  /** A copy of `from` (placed right after it), the given HTML, or a blank page. */
  createArtboard: {
    args: { file: string; name?: string; html?: string; from?: string }
    result: StudioArtboard
  }
  renameArtboard: { args: { file: string; id: string; name: string }; result: StudioArtboard }
  /** Changes an artboard's caption; an empty one removes it. */
  captionArtboard: { args: { file: string; id: string; caption: string }; result: StudioArtboard }
  /** The versions of a screen agree as they are now. */
  syncScreen: { args: { file: string; id: string }; result: StudioArtboard }
  deleteArtboard: { args: { file: string; id: string }; result: undefined }
  /** Keeps one proposal; the rest of its group (and the current design, if asked) goes to the trash. */
  keepProposal: {
    args: { file: string; id: string; replaceCurrent?: boolean }
    result: StudioKeepResult
  }
  /** Undo of a keep. */
  restoreProposals: { args: { file: string; trash: string }; result: { restored: string[] } }
  /** Moves artboards in the layout, as `canvas_arrange` does, at `baseVersion` only. */
  arrange: {
    args: { file: string; moves: readonly ArrangeMove[]; baseVersion: string }
    result: StudioArrangeResult
  }
  /** Stops telling about a new version. */
  dismissUpdate: { args: { version: string }; result: undefined }
  comments: { args: { file: string }; result: { comments: unknown[] } }
  saveComments: { args: { file: string; comments: readonly unknown[] }; result: undefined }
  /** An image of an artboard kept by `saveStill`, by the key of what it shows (`null`: none). */
  readStill: { args: { file: string; key: string }; result: StillFile | null }
  /** Keeps an image of an artboard (WebP or PNG). */
  saveStill: {
    args: {
      file: string
      key: string
      data: Uint8Array
      pageHeight: number
      height: number
      partial?: boolean
    }
    result: undefined
  }
  /** Makes or updates the file's review link with these artboards. */
  share: { args: { file: string; artboards: readonly string[] }; result: StudioShare }
  stopSharing: { args: { file: string }; result: undefined }
  signInToShare: { args: Record<string, never>; result: StudioSignIn }
  signOutOfShare: { args: Record<string, never>; result: undefined }
  /** Moves the project's canvas to its folder or to this person's on this machine. */
  moveCanvas: { args: { project: string; to: StudioPlace['kind'] }; result: StudioPlace }
  /** The components on the project's components file, for the Insert panel. */
  components: {
    args: { project: string }
    result: {
      file: StudioFile | null
      limit: number
      components: StudioComponent[]
      styles: Record<string, string>
    }
  }
  /** The project's export folder, newest first; `open`: whether open and reveal work. */
  exports: { args: { project: string }; result: { exports: StudioExport[]; open: boolean } }
  /** Saves a file in the export folder, never over one (`-2`, `-3`…). */
  saveExport: { args: { project: string; name: string; data: Uint8Array }; result: StudioExport }
  /**
   * "Save as…": shows the system's save dialog (`saveDialog`) and writes the file where the
   * person chose, the only place it writes outside the project; without a dialog, in the export
   * folder (`status: 'project'`, with the `reason`).
   */
  saveExportAs: {
    args: { project: string; name: string; data: Uint8Array }
    result: StudioSaveAsResult
  }
  /** Opens an export (its `path`, relative to the project) on this machine. */
  openExport: { args: { project: string; path: string }; result: undefined }
  /** Shows an export in its folder on this machine. */
  revealExport: { args: { project: string; path: string }; result: undefined }
  /** The agent's activity now, and its events after the event id `since`. */
  activity: { args: { project: string; since?: number }; result: StudioActivity }
  /** Stops the agent's running turns on a project. */
  stop: { args: { project: string }; result: { stopped: number } }
  /** The image of a capture handed out with the activity, or why there is none. */
  captured: {
    args: {
      project: string
      requestId: number
      capture?: StudioCapture
      error?: string
    }
    result: undefined
  }
  /** A message from the page for the host. */
  message: { args: { message: Record<string, unknown> }; result: undefined }
}

export type StudioOp = keyof StudioOps
export type StudioOpArgs<K extends StudioOp> = StudioOps[K]['args']
export type StudioOpResult<K extends StudioOp> = StudioOps[K]['result']

/** The names of the ops, as {@link StudioBackend.run} takes them. */
export const STUDIO_OPS = [
  'state',
  'createFile',
  'renameFile',
  'deleteFile',
  'openFile',
  'readArtboard',
  'saveArtboard',
  'createArtboard',
  'renameArtboard',
  'captionArtboard',
  'syncScreen',
  'deleteArtboard',
  'keepProposal',
  'restoreProposals',
  'arrange',
  'dismissUpdate',
  'comments',
  'saveComments',
  'readStill',
  'saveStill',
  'share',
  'stopSharing',
  'signInToShare',
  'signOutOfShare',
  'moveCanvas',
  'components',
  'exports',
  'saveExport',
  'saveExportAs',
  'openExport',
  'revealExport',
  'activity',
  'captured',
  'stop',
  'message',
] as const satisfies readonly StudioOp[]

/**
 * What the Studio's server does, without a transport: one method per op, and {@link run} for a
 * caller that names the op (an MCP tool's `{ op, ...args }`). Ops resolve to their result or
 * reject with a {@link StudioError}; any other error is a failure of the server.
 */
export type StudioBackend = {
  readonly [K in StudioOp]: (args: StudioOpArgs<K>) => Promise<StudioOpResult<K>>
} & {
  /**
   * Runs an op by name, with arguments that may come from anywhere: an unknown op or arguments
   * that are not an object reject with `bad_input`, a path out of the project with `forbidden`.
   */
  run<K extends StudioOp>(op: K, args: StudioOpArgs<K>): Promise<StudioOpResult<K>>
  run(op: string, args: unknown): Promise<unknown>
}

/** Most moves one `arrange` takes (as `canvas_arrange`). */
const ARRANGE_MOVES = 50

/** How many exports the `exports` op lists. */
const EXPORTS_LISTED = 30

const notFound = (message: string) => new StudioError('not_found', message)
const badInput = (message: string) => new StudioError('bad_input', message)

const fileView = (file: CanvasFile): StudioFile => ({
  key: file.key,
  slug: file.slug,
  name: file.fileName,
})

const bytes = (text: string) => Buffer.byteLength(text, 'utf8')

/** The canvas file of a key: a file's own, or a project's (its default file). */
export async function fileFor(workspace: Workspace, key: unknown): Promise<CanvasFile | undefined> {
  if (typeof key !== 'string') return undefined
  const found = await workspace.fileByKey(key)
  if (found) return found.file
  const project = workspace.byKey(key)
  if (!project) return undefined
  await project.sync()
  return project.file(project.defaultSlug())
}

/** Refuses (`forbidden`) a project whose export folder is a link out of it. */
export async function assertExportFolder(directory: string): Promise<void> {
  if (await exportFolderLeavesProject(directory)) {
    throw new StudioError('forbidden', 'the export folder leads out of the project')
  }
}

/** The image the Studio sent, with only the fields a capture has (sizes as finite numbers). */
function cleanCapture(capture: StudioCapture): StudioCapture {
  const { data, mimeType, width, height, pageHeight, shownHeight, motion } = capture
  const cropped =
    Number.isFinite(pageHeight) && Number.isFinite(shownHeight)
      ? { pageHeight: pageHeight as number, shownHeight: shownHeight as number }
      : {}
  const frames =
    motion &&
    Array.isArray(motion.times) &&
    motion.times.length <= 8 &&
    [...motion.times, motion.count, motion.duration].every(Number.isFinite)
      ? {
          motion: {
            times: [...motion.times],
            count: motion.count,
            duration: motion.duration,
            infinite: motion.infinite === true,
          },
        }
      : {}
  return { data, mimeType, width, height, ...cropped, ...frames }
}

/** The Studio's backend over a `Workspace`: what its HTTP routes and app tools call. */
export function createStudioBackend(options: StudioBackendOptions): StudioBackend {
  const { workspace } = options

  const projectOf = (key: unknown, missing = 'canvas'): Project => {
    const project = typeof key === 'string' ? workspace.byKey(key) : undefined
    if (!project) throw notFound(missing)
    return project
  }
  const fileOf = async (key: unknown): Promise<CanvasFile> => {
    const file = await fileFor(workspace, key)
    if (!file) throw notFound('canvas')
    return file
  }
  /** A file and one of its artboards, synced, as the artboard routes take them. */
  const artboardOf = async (key: unknown, id: unknown): Promise<[CanvasFile, string]> => {
    const file = await fileOf(key)
    if (!isArtboardId(id)) throw notFound('not found')
    await file.sync()
    return [file, id]
  }
  const listed = async (file: CanvasFile, id: string | undefined) =>
    (await file.state()).find((artboard) => artboard.id === id)
  /** The comments' version and, when some are open, how many (one read of the file). */
  const commentsOf = async (file: CanvasFile) => {
    const { version, open } = await file.commentsSummary()
    return { commentsVersion: version, ...(open ? { openComments: open } : {}) }
  }
  /** The agent's status on a project and the artboard it is writing, when the server tracks it. */
  const agentOn = (project: string) => {
    if (!options.activity) return {}
    const busy = options.activity.status(project).busy
    const writing = options.drafts
      ?.of(project)
      .flatMap((draft) => draft.artboards.filter((artboard) => !artboard.done))
      .at(-1)?.name
    return { agent: { busy: busy || Boolean(writing), ...(writing ? { writing } : {}) } }
  }

  const placeOf = (project: Project): StudioPlace => {
    const { other, ...place } = project.place
    return { ...place, ...(other && options.moveCanvas !== false ? { other } : {}) }
  }

  const reviewOf = (): ReviewLinks => {
    if (!options.review) throw notFound('sharing is off')
    return options.review
  }
  /** The service's refusal as the Studio shows it. */
  const reviewed = async <T>(action: () => Promise<T>): Promise<T> => {
    try {
      return await action()
    } catch (error) {
      if (!(error instanceof ReviewError)) throw error
      throw new StudioError(error.code === 'too_large' ? 'too_large' : 'conflict', error.message)
    }
  }

  const stills = options.stills === false ? undefined : (options.stills ?? createStillFiles())

  // One save dialog at a time: a second "Save as…" waits for none, it is refused.
  let dialogOpen = false

  const ops: { [K in StudioOp]: (args: StudioOpArgs<K>) => Promise<StudioOpResult<K>> } = {
    async state({ project: shown = null, slug: requested = null, only = false }) {
      // Only the project asked for: the others are not even read.
      const asked = only && typeof shown === 'string' ? workspace.byKey(shown) : undefined
      const read = only && typeof shown === 'string' ? (asked ? [asked] : []) : workspace.list()
      const listedProjects = await Promise.all(
        read.map(async (project) => {
          await project.sync()
          const ask = project.key === shown ? requested : null
          const file =
            (typeof ask === 'string' && ask ? project.file(ask) : undefined) ??
            project.file(project.defaultSlug()) ??
            (project.files()[0] as CanvasFile)
          const files = await Promise.all(
            project.files().map(async (entry) => {
              await entry.sync()
              return { ...fileView(entry), count: entry.list().length }
            }),
          )
          const findings = options.designFindings?.of(project.key, file.slug) ?? {}
          return {
            key: project.key,
            name: project.name,
            directory: project.directory,
            place: placeOf(project),
            file: fileView(file),
            files,
            artboards: await file.state(),
            ...(await commentsOf(file)),
            ...agentOn(project.key),
            ...(options.review ? { share: await options.review.status(file) } : {}),
            ...(Object.keys(findings).length ? { findings } : {}),
          }
        }),
      )
      const projects = listedProjects.filter(
        (project) => project.files.some((file) => file.count > 0) || project.key === shown,
      )
      const update = options.update?.notice()
      return {
        hubPort: options.hubPort?.() ?? null,
        hubError: options.hubError?.() ?? null,
        projects: only ? projects.slice(0, 1) : projects,
        ...(update ? { update } : {}),
      }
    },

    async createFile(args) {
      const project = projectOf(args.project)
      await project.sync(0)
      const from = typeof args.from === 'string' ? args.from : undefined
      const source = from ? project.file(from) : undefined
      if (from && !source) throw notFound('not found')
      const wanted =
        typeof args.name === 'string' && args.name.trim() ? args.name.trim() : undefined
      const name = wanted ?? (source ? `${source.fileName} copy` : 'Untitled')
      const taken = new Set(project.files().map((file) => file.fileName.toLowerCase()))
      if (wanted && !source && taken.has(wanted.toLowerCase())) {
        throw new StudioError('conflict', 'name taken')
      }
      let unique = name
      for (let count = 2; !wanted && taken.has(unique.toLowerCase()); count++) {
        unique = `${name} ${count}`
      }
      return fileView(await project.createFile(unique, source ? { from: source.slug } : {}))
    },

    async renameFile(args) {
      const project = projectOf(args.project)
      await project.sync(0)
      if (!isFileSlug(args.slug)) throw notFound('not found')
      if (typeof args.name !== 'string' || !args.name.trim()) throw badInput('name is required')
      let renamed: CanvasFile | undefined
      try {
        renamed = await project.renameFile(args.slug, args.name)
      } catch (error) {
        throw new StudioError('conflict', error instanceof Error ? error.message : String(error))
      }
      if (!renamed) throw notFound('not found')
      return fileView(renamed)
    },

    async deleteFile(args) {
      const project = projectOf(args.project)
      await project.sync(0)
      if (!isFileSlug(args.slug)) throw notFound('not found')
      let deleted: boolean
      try {
        deleted = await project.deleteFile(args.slug)
      } catch (error) {
        throw new StudioError('conflict', error instanceof Error ? error.message : String(error))
      }
      if (!deleted) throw notFound('not found')
      return undefined
    },

    async openFile(args) {
      const project = projectOf(args.project)
      await project.sync(0)
      if (!isFileSlug(args.slug)) throw badInput('file is required')
      if (!(await project.setOpen(args.slug))) throw notFound('not found')
      return undefined
    },

    async readArtboard(args) {
      const [file, id] = await artboardOf(args.file, args.id)
      const document = await file.read(id)
      return document ? { html: document.html, version: document.version } : null
    },

    async saveArtboard(args) {
      const [file, id] = await artboardOf(args.file, args.id)
      if (typeof args.html !== 'string' || typeof args.baseVersion !== 'string') {
        throw badInput('html and baseVersion are required')
      }
      if (bytes(args.html) > STUDIO_DOCUMENT_LIMIT) {
        throw new StudioError('too_large', 'html too large')
      }
      const seen = Array.isArray(args.seen)
        ? args.seen.filter((version): version is string => typeof version === 'string').slice(-100)
        : []
      const result = await file.write(id, args.html, {
        baseVersion: args.baseVersion,
        accept: seen,
        editedBy: 'human',
      })
      if (result.ok) return { status: 'ok', version: result.version }
      if (!result.current) return { status: 'gone' }
      return { status: 'conflict', version: result.current.version, html: result.current.html }
    },

    async createArtboard(args) {
      const file = await fileOf(args.file)
      if (typeof args.html === 'string' && bytes(args.html) > STUDIO_DOCUMENT_LIMIT) {
        throw new StudioError('too_large', 'html too large')
      }
      await file.sync(0)
      const from = isArtboardId(args.from) ? file.get(args.from) : undefined
      if (args.from !== undefined && !from) throw notFound('not found')
      const source = from ? await file.read(from.id) : undefined
      const name =
        typeof args.name === 'string' && args.name.trim()
          ? args.name.trim().slice(0, 200)
          : from
            ? `${from.name} copy`
            : 'Untitled'
      const html = source?.html ?? (typeof args.html === 'string' ? args.html : BLANK_ARTBOARD)
      const [created] = await file.create(
        [
          {
            name,
            html,
            ...(from?.width ? { width: from.width } : {}),
            ...(from?.caption ? { caption: from.caption } : {}),
            ...(from?.basedOn ? { basedOn: from.basedOn } : {}),
            ...(from?.platform ? { platform: from.platform } : {}),
          },
        ],
        from?.group,
        Date.now(),
        { editedBy: 'human', ...(from ? { after: from.id } : {}) },
      )
      return ((await listed(file, created?.id)) ?? created) as StudioArtboard
    },

    async renameArtboard(args) {
      const [file, id] = await artboardOf(args.file, args.id)
      if (typeof args.name !== 'string' || !args.name.trim()) throw badInput('name is required')
      const renamed = await file.rename(id, args.name.slice(0, 200))
      if (!renamed) throw notFound('not found')
      return ((await listed(file, id)) ?? renamed) as StudioArtboard
    },

    async captionArtboard(args) {
      const [file, id] = await artboardOf(args.file, args.id)
      if (typeof args.caption !== 'string') throw badInput('caption is required')
      const changed = await file.setCaption(id, args.caption)
      if (!changed) throw notFound('not found')
      return ((await listed(file, id)) ?? changed) as StudioArtboard
    },

    async syncScreen(args) {
      const [file, id] = await artboardOf(args.file, args.id)
      if (!(await file.syncScreen(id))) throw notFound('no other version')
      return (await listed(file, id)) as StudioArtboard
    },

    async deleteArtboard(args) {
      const [file, id] = await artboardOf(args.file, args.id)
      if (!(await file.remove(id))) throw notFound('not found')
      return undefined
    },

    async keepProposal(args) {
      const file = await fileOf(args.file)
      if (!isArtboardId(args.id)) throw notFound('not a proposal')
      const result = await file.keep(args.id, { replaceCurrent: args.replaceCurrent === true })
      if (!result.ok) {
        throw result.error === 'not_a_proposal'
          ? notFound('not a proposal')
          : new StudioError('conflict', 'no other proposal')
      }
      return {
        // A kept artboard always has a group: it was a proposal.
        kept: { id: result.kept.id, name: result.kept.name, group: result.kept.group as string },
        removed: result.removed.map((artboard) => ({ id: artboard.id, name: artboard.name })),
        ...(result.replaced
          ? { replaced: { id: result.replaced.id, name: result.replaced.name } }
          : {}),
        trash: result.trash,
      }
    },

    async restoreProposals(args) {
      const file = await fileOf(args.file)
      const restored = typeof args.trash === 'string' ? await file.restore(args.trash) : undefined
      if (!restored) throw notFound('nothing to restore')
      return { restored }
    },

    async arrange(args) {
      const file = await fileOf(args.file)
      if (typeof args.baseVersion !== 'string') throw badInput('baseVersion is required')
      const moves = Array.isArray(args.moves) ? args.moves : []
      if (!moves.length || moves.length > ARRANGE_MOVES) {
        throw badInput(`moves must be 1 to ${ARRANGE_MOVES} moves`)
      }
      for (const move of moves) {
        const op = (move as { op?: unknown } | null)?.op
        if (!(ARRANGE_OPS as readonly unknown[]).includes(op)) throw badInput(`unknown op ${op}`)
      }
      let result: Awaited<ReturnType<CanvasFile['arrange']>>
      try {
        result = await file.arrange(moves, { baseVersion: args.baseVersion })
      } catch (error) {
        if (error instanceof ArrangeError) throw badInput(error.message)
        throw error
      }
      return {
        status: result.ok ? 'ok' : 'conflict',
        version: result.version,
        artboards: await file.state(),
      }
    },

    async dismissUpdate(args) {
      if (!options.update) throw notFound('update')
      if (typeof args.version !== 'string' || !args.version || args.version.length > 100) {
        throw badInput('version is required')
      }
      await options.update.dismiss(args.version)
      return undefined
    },

    async comments(args) {
      const file = await fileOf(args.file)
      return { comments: await file.comments() }
    },

    async saveComments(args) {
      const file = await fileOf(args.file)
      if (!Array.isArray(args.comments)) throw badInput('comments must be an array')
      if (bytes(JSON.stringify(args.comments)) > STUDIO_DOCUMENT_LIMIT) {
        throw new StudioError('too_large', 'comments too large')
      }
      // A page that saves its list must not drop a reply the agent wrote since it read it.
      const incoming = args.comments
      await file.updateComments((saved) =>
        keepReviewComments(
          keepAssistantReplies(incoming, saved) as CanvasComment[],
          saved as CanvasComment[],
        ),
      )
      return undefined
    },

    async readStill(args) {
      await fileOf(args.file)
      return (await stills?.read(args.key)) ?? null
    },

    async saveStill(args) {
      await fileOf(args.file)
      const { key, data, pageHeight, height, partial } = args
      if (
        stills &&
        !(await stills.save(key, { data, pageHeight, height, partial: partial === true }))
      ) {
        throw badInput('not an image of an artboard')
      }
      return undefined
    },

    async share(args) {
      const file = await fileOf(args.file)
      if (!Array.isArray(args.artboards)) throw badInput('artboards must be an array')
      const review = reviewOf()
      await reviewed(() => review.share(file, args.artboards.filter(isArtboardId)))
      return review.status(file)
    },

    async stopSharing(args) {
      const file = await fileOf(args.file)
      await reviewed(() => reviewOf().stop(file))
      return undefined
    },

    signInToShare: () => reviewed(() => reviewOf().signIn()),

    async signOutOfShare() {
      await reviewOf().signOut()
      return undefined
    },

    async moveCanvas(args) {
      const project = projectOf(args.project)
      if (options.moveCanvas === false) throw notFound('moving the canvas is off')
      if (args.to !== 'project' && args.to !== 'computer') throw badInput('to is required')
      try {
        await project.move(args.to)
      } catch (error) {
        if (error instanceof CanvasMoveError) throw new StudioError('conflict', error.message)
        throw error
      }
      return placeOf(project)
    },

    async components(args) {
      const project = projectOf(args.project)
      await project.sync(0)
      const file = project.file(COMPONENTS_FILE.slug)
      const store = file?.store()
      const components = (store ? await readComponents(store) : []) as StudioComponent[]
      const styles: Record<string, string> = {}
      for (const { id } of store ? await store.list() : []) {
        const artboard = await store?.get(id)
        if (artboard) styles[id] = artboardStyles(artboard.html)
      }
      return {
        file: file ? fileView(file) : null,
        limit: DEFAULT_MAX_INSERT_HTML,
        components,
        styles,
      }
    },

    async exports(args) {
      const { directory, root } = projectOf(args.project, 'unknown project')
      await assertExportFolder(directory)
      const exports = [...(await listExports(directory)), ...(await listSavedExports(root))]
        .sort((a, b) => b.time - a.time || a.name.localeCompare(b.name))
        .slice(0, EXPORTS_LISTED)
      return { exports, open: Boolean(options.openExports) }
    },

    async saveExport(args) {
      const { directory } = projectOf(args.project, 'unknown project')
      const name = exportFileName(typeof args.name === 'string' ? args.name : null)
      if (!name) throw badInput('bad file name')
      if (!(args.data instanceof Uint8Array)) throw badInput('data must be bytes')
      if (args.data.byteLength > STUDIO_EXPORT_LIMIT) {
        throw new StudioError('too_large', `larger than ${STUDIO_EXPORT_LIMIT / 1024 / 1024} MB`)
      }
      await assertExportFolder(directory)
      return saveExport(directory, name, args.data)
    },

    async saveExportAs(args) {
      const project = projectOf(args.project, 'unknown project')
      const name = exportFileName(typeof args.name === 'string' ? args.name : null)
      if (!name) throw badInput('bad file name')
      if (!(args.data instanceof Uint8Array)) throw badInput('data must be bytes')
      if (args.data.byteLength > STUDIO_EXPORT_LIMIT) {
        throw new StudioError('too_large', `larger than ${STUDIO_EXPORT_LIMIT / 1024 / 1024} MB`)
      }
      const open = Boolean(options.openExports)
      const inProject = async (reason: string): Promise<StudioSaveAsResult> => {
        await assertExportFolder(project.directory)
        const saved = await saveExport(project.directory, name, args.data)
        return { status: 'project', export: saved, reason, open }
      }
      const dialog = options.saveDialog
      if (!dialog) return inProject('this server shows no save dialog')
      if (dialogOpen) throw new StudioError('conflict', 'a save dialog is already open')
      dialogOpen = true
      let answer: SaveDialogAnswer & { tool?: SaveDialogTool }
      try {
        const home = homedir()
        const folder =
          (await exportDialogFolder(project.root, [path.join(home, 'Downloads'), home])) ?? home
        const request = { name, folder }
        answer = await (dialog === true ? showSaveDialog(request) : dialog(request))
      } finally {
        dialogOpen = false
      }
      if ('unavailable' in answer) return inProject(`no save dialog here: ${answer.unavailable}`)
      if ('canceled' in answer) return { status: 'canceled', open }
      // The file the dialog answered (its extension added when the person dropped it), and only
      // that one: replaced only when the dialog itself asked the person.
      const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
      const target = withExtension(answer.path, extension)
      const confirmed = !target.changed && DIALOG_CONFIRMS_OVERWRITE[answer.tool ?? 'kdialog']
      const written = await writeFileAt(target.path, args.data, {
        ...(confirmed ? { overwrite: true } : { numbered: true }),
      })
      const time = Date.now()
      await rememberSavedExport(project.root, written, time)
      const base = path.basename(written)
      return {
        status: 'saved',
        export: {
          name: base,
          path: written,
          format: base.slice(base.lastIndexOf('.') + 1).toLowerCase(),
          time,
          size: args.data.byteLength,
        },
        open,
      }
    },

    openExport: (args) => openExport(args, 'open'),
    revealExport: (args) => openExport(args, 'reveal'),

    async activity(args) {
      const project = projectOf(args.project)
      if (!options.activity) throw notFound('canvas')
      const since = typeof args.since === 'number' && Number.isSafeInteger(args.since)
      return {
        status: options.activity.status(project.key),
        drafts: options.drafts?.of(project.key) ?? [],
        events: since ? options.activity.since(project.key, args.since as number) : [],
        ...(options.captures ? { captures: options.captures.take(project.key) } : {}),
      }
    },

    async captured(args) {
      const project = projectOf(args.project)
      if (!options.captures) throw notFound('capture')
      if (typeof args.requestId !== 'number') throw badInput('requestId must be a number')
      const capture = args.capture
      const valid =
        capture &&
        typeof capture.data === 'string' &&
        capture.data.length <= CAPTURE_BASE64_LIMIT &&
        typeof capture.mimeType === 'string' &&
        /^image\//.test(capture.mimeType) &&
        Number.isFinite(capture.width) &&
        Number.isFinite(capture.height)
      const answered = options.captures.answer(
        project.key,
        args.requestId,
        valid
          ? { ok: true, capture: cleanCapture(capture) }
          : {
              ok: false,
              error:
                typeof args.error === 'string'
                  ? args.error.slice(0, 500)
                  : 'The Studio sent no image.',
            },
      )
      if (!answered) throw notFound('no such capture')
      return undefined
    },

    async stop(args) {
      const project = projectOf(args.project)
      if (!options.activity) throw notFound('canvas')
      return { stopped: await options.activity.stop(project.key) }
    },

    async message(args) {
      const { message } = args
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        throw badInput('message must be an object')
      }
      if (bytes(JSON.stringify(message)) > STUDIO_MESSAGE_LIMIT) {
        throw new StudioError('too_large', 'message too large')
      }
      if (!options.onMessage) throw notFound('no host')
      options.onMessage(message)
      return undefined
    },
  }

  async function openExport(
    args: StudioOpArgs<'openExport'>,
    how: 'open' | 'reveal',
  ): Promise<undefined> {
    const { directory, root } = projectOf(args.project, 'unknown project')
    const opener = options.openExports
    if (!opener) throw notFound('opening exports is off')
    // A file the person saved elsewhere with "Save as…" (remembered by the project), or one of
    // the export folder.
    const saved = await savedExportFileOf(root, args.path)
    if (!saved) await assertExportFolder(directory)
    const file = saved ?? (await exportFileOf(directory, args.path))
    if (!file) throw notFound('not an export of the project')
    await (opener === true ? openOnThisMachine(file, how) : opener(file, how))
    return undefined
  }

  async function run(op: string, args: unknown): Promise<unknown> {
    if (!(STUDIO_OPS as readonly string[]).includes(op)) throw badInput(`unknown op "${op}"`)
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw badInput('args must be an object')
    }
    try {
      return await (ops[op as StudioOp] as (args: unknown) => Promise<unknown>)(args)
    } catch (error) {
      if (
        error instanceof OutsideProjectError ||
        (error instanceof Error && error.name === 'OutsideProjectError')
      ) {
        throw new StudioError('forbidden', (error as Error).message)
      }
      throw error
    }
  }

  return { ...ops, run } as StudioBackend
}

type SavedReply = { id?: unknown; author?: unknown }
type SavedComment = { id?: unknown; replies?: SavedReply[] }

/**
 * The comments a page saves, with the assistant's replies of the saved ones it lacks (by id), in
 * their place by date. A page saves its whole list a moment after a change; the agent's reply may
 * have been written in between.
 */
export function keepAssistantReplies(
  incoming: readonly unknown[],
  saved: readonly unknown[],
): unknown[] {
  const savedById = new Map<unknown, SavedComment>()
  for (const comment of saved as SavedComment[]) {
    if (comment && typeof comment === 'object') savedById.set(comment.id, comment)
  }
  return incoming.map((entry) => {
    const comment = entry as SavedComment
    const before = comment && typeof comment === 'object' ? savedById.get(comment.id) : undefined
    if (!before || !Array.isArray(before.replies)) return entry
    const replies = Array.isArray(comment.replies) ? comment.replies : []
    const ids = new Set(replies.map((reply) => reply?.id))
    const missing = before.replies.filter(
      (reply) => reply && reply.author === 'assistant' && !ids.has(reply.id),
    )
    if (!missing.length) return entry
    const merged = [...replies, ...missing].sort((a, b) =>
      String((a as { createdAt?: unknown }).createdAt ?? '').localeCompare(
        String((b as { createdAt?: unknown }).createdAt ?? ''),
      ),
    )
    return { ...comment, replies: merged }
  })
}
