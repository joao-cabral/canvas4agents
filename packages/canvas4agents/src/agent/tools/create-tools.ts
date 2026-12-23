import { componentCode } from '../../export/component.js'
import {
  DEFAULT_EXPORT_FOLDER,
  EXPORT_FORMATS,
  EXPORT_MIME,
  type ExportFormat,
  exportBaseName,
  exportDestination,
  exportEnding,
  isAnimatedFormat,
  joinOutside,
  uniqueNames,
} from '../../export/files.js'
import { elementDocument } from '../../export/html.js'
import { createPdf } from '../../export/pdf.js'
import { DEFAULT_MAX_INSERT_HTML } from '../../protocol.js'
import { type AgentEventInput, callLabel, createLabel, editLabel } from '../activity.js'
import {
  ArrangeError,
  type ArrangeMove,
  type ArrangePlace,
  cleanRow,
  layoutRows,
  layoutVersion,
  type RowRef,
} from '../arrange.js'
import { cleanCaption } from '../caption.js'
import { qualifyId, splitId } from '../collections.js'
import {
  addedHtml,
  DEFAULT_COMPONENTS_COLLECTION,
  type ProjectComponent,
  readComponents,
  reuseWarnings,
} from '../components.js'
import { describe } from '../describe.js'
import { type BriefSummary, briefLine } from '../design-brief.js'
import {
  type DesignFinding,
  type DesignFindings,
  findingLines,
  locateFindings,
} from '../design-findings.js'
import { checkHtml, cornerFindings } from '../design-rules.js'
import { apply, read } from '../document.js'
import { fromBase64, type LiveCapture, type LiveComment, type LiveRect } from '../live.js'
import { applyOperations, type Operation } from '../operations.js'
import {
  isPlatform,
  PLATFORM_NAMES,
  PLATFORMS,
  type Platform,
  type ScreenVersion,
  screenOf,
  screenStatus,
  screensOf,
} from '../screens.js'
import type { DocumentStore } from '../store.js'
import {
  type CanvasToolName,
  type JsonSchema,
  PLACE,
  TOOL_INPUTS,
  type ToolTextOptions,
  toolDescriptions,
} from './descriptions.js'
import type {
  LiveEditors,
  ToolArtboard,
  ToolArtboardInput,
  ToolFile,
  ToolProject,
} from './project.js'

/** A tool call: its id (to tie streamed drafts to it) and the agent session, when the host has them. */
export type ToolCall = { id?: string; session?: string }

export type ToolResult = {
  /** Text for the agent (JSON or plain lines). */
  text: string
  /** canvas_capture: the image. */
  image?: LiveCapture
  /** The call did not do what was asked (a conflict, an invalid operation). */
  isError?: boolean
}

/** One canvas tool, for any agent host: MCP, an SDK's tool list, a plugin. */
export type CanvasTool = {
  name: CanvasToolName
  title: string
  description: string
  input: JsonSchema
  /** Only reads. */
  readOnly?: boolean
  /** Its input is large and worth streaming (canvas_create): hosts should not buffer or wrap it. */
  streamsInput?: boolean
  run(input: unknown, call?: ToolCall): Promise<ToolResult>
}

/** What a tool call does, for an editor to show (an agent cursor, a status); `project` is the host's. */
export type ToolActivity = Omit<AgentEventInput, 'project'>

export type CanvasToolsOptions = ToolTextOptions & {
  /** Refuses an artboard longer than this many characters after the operations. */
  maxHtmlBytes?: number
  /**
   * The built-in design check of what canvas_create and canvas_apply write (corners that do not
   * follow the box around them, emoji as icons, colored glows, placeholder content, stock
   * phrases). Its findings go with the ones of `designCheck`. Default `true`.
   */
  builtInCheck?: boolean
  /** How long capture and replies wait for the editor to show a file after `openEditor`. Default 20 s. */
  openTimeoutMs?: number
}

type Written = { id: string; html: string; width?: number | undefined }

/** An artboard just written, for a design check. `label` is its id as the tools give it. */
export type CheckedArtboard = { file: ToolFile; id: string; label: string; html: string }

export type CanvasToolsDeps = {
  project: ToolProject
  /**
   * Live editors: they are the source of truth for the files they show; capture needs one. With
   * `project.key`, only what they show of that project counts (`LiveEditors.forProject`).
   */
  live?: LiveEditors
  /**
   * Asks the host to open its editor on a file (after canvas_create, with the new artboards, or
   * before a capture of a file no editor shows).
   */
  openEditor?: (file: ToolFile, artboards?: readonly ToolArtboard[]) => Promise<void>
  /**
   * canvas_capture through an editor the server cannot reach (such as the Studio inside a chat),
   * when no live editor shows the file: the image, or `undefined` to go on as without it (the
   * live editors, opening one). Rejects with what the agent should tell the user.
   */
  capture?: (
    file: ToolFile,
    id: string,
    options: { rect?: LiveRect; width?: number; times?: number[] },
  ) => Promise<LiveCapture | undefined>
  /**
   * Where the user opens the editor on a file (such as the Studio's address). The tools give it to
   * the agent, which shares it when the user does not see the canvas yet. When the address is
   * the host's own panel, which the user cannot open by a link, set `options.editorLink: 'none'`.
   */
  editorUrl?: (file: ToolFile) => string | undefined
  /** Each call's start and end events. */
  onActivity?: (event: ToolActivity, call: ToolCall) => void
  /** canvas_create made its artboards (`call.id` ties them to the draft the editor showed) or failed. */
  onCreated?: (call: ToolCall, file: ToolFile, artboards: readonly ToolArtboard[]) => void
  onCreateFailed?: (call: ToolCall) => void
  /**
   * More design checks of the HTML just written (create, apply), next to the built-in one
   * (`options.builtInCheck`): the host runs its linter and returns
   * what it found on each artboard (`file` and `artboard` set from the input), or `undefined`
   * when it did not run. The tools place findings given by selector or line (`nodeId`), list them
   * in the result and keep them in `designFindings`. A failing check never fails the tool.
   */
  designCheck?: (
    written: readonly CheckedArtboard[],
  ) => Promise<readonly DesignFinding[] | undefined>
  /** Where the latest findings per artboard go, for an editor to show (the Studio's own option). */
  designFindings?: DesignFindings
  /**
   * Lines added to a create or apply result about the HTML just written: the older, plain-text
   * form of `designCheck`, still added after its lines.
   */
  check?: (written: readonly CheckedArtboard[]) => Promise<string[]>
  /** Lines added to a create result (such as how to set up a design brief). */
  createNotes?: (file: ToolFile) => Promise<string[]>
  options?: CanvasToolsOptions
}

const json = (value: unknown, isError = false): ToolResult => ({
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
  ...(isError ? { isError } : {}),
})

const TITLES: Record<CanvasToolName, string> = {
  canvas_create: 'Create artboards',
  canvas_list: 'List the canvas',
  canvas_read: 'Read an artboard',
  canvas_describe: 'Describe an artboard',
  canvas_apply: 'Change an artboard',
  canvas_capture: 'Capture an artboard',
  canvas_export: 'Export artboards as files',
  canvas_comments: 'List comments',
  canvas_reply_comment: 'Reply to a comment',
  canvas_components: 'List the project components',
  canvas_design_context: 'Read the design brief',
  canvas_arrange: 'Arrange the artboards',
}

/** Most frames one capture draws, and the latest time (ms) of a frame. */
const CAPTURE_TIMES_MAX = 8
const CAPTURE_TIME_LIMIT = 60_000

/** Validates the create input beyond its schema, so a bad call explains itself. */
export function parseCreateInput(input: unknown): {
  file?: string
  group?: string
  artboards: ToolArtboardInput[]
  /** The current design they are proposals for (id as given, maybe qualified by file). */
  basedOn?: string
  /** The name of the screen they are the versions of, one per platform. */
  screen?: string
  /** The artboard they are other versions of (id as given). */
  versionOf?: string
  /** The platform of that artboard, when it has none yet. */
  currentPlatform?: Platform
  /** Where they go in the layout (ids as given, maybe qualified by file). */
  place?: ArrangePlace
} {
  const {
    group,
    artboards,
    file,
    basedOn,
    screen: rawScreen,
    versionOf: rawVersionOf,
    currentPlatform,
  } = (input ?? {}) as {
    screen?: unknown
    versionOf?: unknown
    currentPlatform?: unknown
    group?: unknown
    basedOn?: unknown
    artboards?: unknown
    file?: unknown
  }
  const place = parsePlace(input)
  if (!Array.isArray(artboards) || artboards.length < 1 || artboards.length > 4) {
    throw new Error('Pass 1 to 4 artboards.')
  }
  const parsed = artboards.map((item, index) => {
    const {
      name,
      html,
      width,
      caption: rawCaption,
      platform,
    } = (item ?? {}) as {
      name?: unknown
      caption?: unknown
      platform?: unknown
      html?: unknown
      width?: unknown
    }
    if (typeof html !== 'string' || !html.trim())
      throw new Error(`Artboard ${index + 1} has no html.`)
    if (width !== undefined && width !== null && !wholeIn(width, 240, 3840)) {
      throw new Error(
        `Artboard ${index + 1} has the width ${JSON.stringify(width)}: pass a whole number of px from 240 to 3840 (such as 390 for a phone, 480 for a component), or none for 1280.`,
      )
    }
    const caption = cleanCaption(rawCaption)
    if (platform !== undefined && platform !== null && !isPlatform(platform)) {
      throw new Error(`Artboard ${index + 1}: \`platform\` is one of ${PLATFORMS.join(', ')}.`)
    }
    return {
      name: typeof name === 'string' && name.trim() ? name.trim() : `Artboard ${index + 1}`,
      html,
      ...(typeof width === 'number' ? { width } : {}),
      ...(caption ? { caption } : {}),
      ...(isPlatform(platform) ? { platform } : {}),
    }
  })
  const name = typeof group === 'string' && group.trim() ? group.trim() : undefined
  const text = (value: unknown) =>
    typeof value === 'string' && value.trim() ? value.trim() : undefined
  const screen = text(rawScreen)?.slice(0, 200)
  const versionOf = text(rawVersionOf)
  if (screen !== undefined || versionOf !== undefined) {
    if (name || text(basedOn) || (screen && versionOf)) {
      throw new Error(
        'The versions of a screen are not proposals: pass `screen` or `versionOf` alone, without `group` or `basedOn`.',
      )
    }
    const platforms = new Set(parsed.flatMap((artboard) => artboard.platform ?? []))
    if (platforms.size !== parsed.length) {
      throw new Error('Each version of a screen needs its own `platform`.')
    }
    if (screen && parsed.length < 2) {
      throw new Error(
        '`screen` takes two versions or more. To add one to a screen on the canvas, use `versionOf`.',
      )
    }
  } else if (parsed.length > 1 && !name) throw new Error('Variations need a `group` name.')
  if (basedOn !== undefined && basedOn !== null && typeof basedOn !== 'string') {
    throw new Error('`basedOn` must be an artboard id, such as one from canvas_list.')
  }
  const current = basedOn?.trim()
  const fileName = typeof file === 'string' && file.trim() ? file.trim().slice(0, 200) : undefined
  return {
    ...(fileName ? { file: fileName } : {}),
    ...(name ? { group: name } : {}),
    artboards: parsed,
    ...(current ? { basedOn: current } : {}),
    ...(screen ? { screen } : {}),
    ...(versionOf ? { versionOf } : {}),
    ...(isPlatform(currentPlatform) ? { currentPlatform } : {}),
    ...(place ? { place } : {}),
  }
}

/** canvas_create's placement: one of below, before, after or row (with column), or none. */
function parsePlace(input: unknown): ArrangePlace | undefined {
  const raw = (input ?? {}) as Record<string, unknown>
  const text = (key: string) => {
    const value = raw[key]
    if (value === undefined || value === null) return undefined
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`\`${key}\` must be an artboard id, such as one from canvas_list.`)
    }
    return value.trim()
  }
  const below = text('below')
  const before = text('before')
  const after = text('after')
  const row = raw.row === null ? undefined : raw.row
  if (row !== undefined && typeof row !== 'number' && (typeof row !== 'string' || !cleanRow(row))) {
    throw new Error('`row` must be a row name or number.')
  }
  const column = raw.column === null ? undefined : raw.column
  const given = [below, before, after, row].filter((value) => value !== undefined).length
  if (given > 1) throw new Error('Give one place: `below`, `before`, `after` or `row`.')
  if (column !== undefined && row === undefined) throw new Error('`column` goes with `row`.')
  if (!given) return undefined
  return {
    ...(below ? { below } : {}),
    ...(before ? { before } : {}),
    ...(after ? { after } : {}),
    ...(row !== undefined ? { row: row as RowRef } : {}),
    ...(column !== undefined ? { column: column as number } : {}),
  }
}

/** canvas_arrange's input, checked beyond its schema (ids as given, maybe qualified by file). */
export function parseArrangeInput(input: unknown): {
  file?: string
  baseVersion: string
  moves: ArrangeMove[]
} {
  const raw = (input ?? {}) as Record<string, unknown>
  if (typeof raw.baseVersion !== 'string' || !raw.baseVersion.trim()) {
    throw new Error(
      'Pass `baseVersion`: the layoutVersion from canvas_describe without an id (or canvas_list).',
    )
  }
  if (!Array.isArray(raw.moves) || !raw.moves.length) {
    throw new Error(
      'Pass `moves`: 1 to 50 moves, such as { "op": "move", "artboards": ["a2"], "below": "a" }.',
    )
  }
  const moves = raw.moves.map((move, index) => {
    if (!move || typeof move !== 'object' || Array.isArray(move)) {
      throw new Error(`Move ${index + 1} is not an object.`)
    }
    const op = (move as { op?: unknown }).op
    if (op !== 'move' && op !== 'moveRow' && op !== 'renameRow') {
      throw new Error(
        `Move ${index + 1} has the op ${JSON.stringify(op)}: use "move", "moveRow" or "renameRow".`,
      )
    }
    return move as ArrangeMove
  })
  const file = typeof raw.file === 'string' && raw.file.trim() ? raw.file.trim() : undefined
  return { ...(file ? { file } : {}), baseVersion: raw.baseVersion.trim(), moves }
}

const wholeIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max

/** Validates the capture input beyond its schema, as canvas_create does its widths. */
export function parseCaptureInput(input: unknown): {
  rect?: LiveRect
  width?: number
  times?: number[]
} {
  const { rect, width, times } = (input ?? {}) as {
    rect?: unknown
    width?: unknown
    times?: unknown
  }
  if (
    times !== undefined &&
    times !== null &&
    (!Array.isArray(times) ||
      times.length < 1 ||
      times.length > CAPTURE_TIMES_MAX ||
      !times.every((time) => wholeIn(time, 0, CAPTURE_TIME_LIMIT)))
  ) {
    throw new Error(
      `The times ${JSON.stringify(times)} are not 1 to ${CAPTURE_TIMES_MAX} whole numbers of ms from 0 to ${CAPTURE_TIME_LIMIT}, such as [0, 200, 400].`,
    )
  }
  const rest = {
    ...(typeof width === 'number' ? { width } : {}),
    ...(Array.isArray(times) ? { times: times as number[] } : {}),
  }
  if (width !== undefined && width !== null && !wholeIn(width, 64, 1024)) {
    throw new Error(
      `The image width ${JSON.stringify(width)} is not a whole number of px from 64 to 1024; pass one, or none for 1024.`,
    )
  }
  if (rect === undefined || rect === null) return rest
  const { x, y, width: w, height: h } = rect as Record<string, unknown>
  const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  if (
    typeof rect !== 'object' ||
    !number(x) ||
    !number(y) ||
    !number(w) ||
    !number(h) ||
    (x as number) < 0 ||
    (y as number) < 0 ||
    (w as number) <= 0 ||
    (h as number) <= 0
  ) {
    throw new Error(
      `The rect ${JSON.stringify(rect)} is not a part of the page: pass x and y from 0 and a width and height over 0, in page px from the top-left.`,
    )
  }
  return {
    rect: { x, y, width: w, height: h } as LiveRect,
    ...rest,
  }
}

/** canvas_export's input, checked. */
export type ExportInput = {
  format: ExportFormat
  /** One artboard, or several, or (neither) every artboard of `file`. */
  id?: string
  artboards?: string[]
  file?: string
  nodeId?: string
  scale: 1 | 2
  transparent: boolean
  /** PDF: one file for all (default) or one each. */
  combine: boolean
  /** Folder relative to the project, `/` between folders (`''` is the project folder). */
  folder: string
  /**
   * Instead of `folder`: a folder or a file outside the project (absolute or `~`), where the
   * person asked for it.
   */
  outside?: { kind: 'folder' | 'file'; path: string }
  /** Replace files of the same name; else a new file is numbered (`-2`, `-3`…). */
  overwrite: boolean
}

/** Validates canvas_export's input beyond its schema (and the folder: inside the project). */
/** canvas_capture's text: the image's size, and when the page was too tall, what it leaves out. */
export function captureText(ref: string, image: LiveCapture, times?: readonly number[]): string {
  const size = `${ref}: ${image.width}x${image.height} px${motionText(image, times)}`
  if (image.pageHeight === undefined || image.shownHeight === undefined) return size
  return `${size}. Cropped: the page is ${Math.round(image.pageHeight)} px tall and the image shows its top ${Math.round(image.shownHeight)} px; the rest (such as a footer) is not in it.`
}

function motionText(image: LiveCapture, times?: readonly number[]): string {
  const { motion } = image
  if (!motion) {
    return times ? '. The open editor is an older version: it ignored `times`' : ''
  }
  const frames = `. Frames at ${motion.times.join(', ')} ms`
  if (!motion.count) {
    return `${frames}, all alike: the page has no CSS or Web Animations API animation when it loads (one that starts on hover or that a script draws frame by frame cannot be captured by time)`
  }
  const length = Math.round(motion.duration)
  return `${frames}; ${motion.count} animation${motion.count === 1 ? '' : 's'}, ${motion.infinite ? `endless (one pass takes ${length} ms)` : `over at ${length} ms`}`
}

export function parseExportInput(input: unknown): ExportInput {
  const raw = (input ?? {}) as Record<string, unknown>
  const format = raw.format
  if (typeof format !== 'string' || !EXPORT_FORMATS.includes(format as ExportFormat)) {
    throw new Error(
      `The format ${JSON.stringify(format)} is not one of ${EXPORT_FORMATS.map((item) => `"${item}"`).join(', ')}.`,
    )
  }
  const scale = raw.scale ?? 2
  if (scale !== 1 && scale !== 2) {
    throw new Error(`The scale ${JSON.stringify(raw.scale)} is not 1 or 2.`)
  }
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : undefined
  const artboards = Array.isArray(raw.artboards)
    ? raw.artboards.filter(
        (item): item is string => typeof item === 'string' && Boolean(item.trim()),
      )
    : undefined
  if (id && artboards?.length)
    throw new Error('Pass `id` for one artboard or `artboards`, not both.')
  const nodeId = typeof raw.nodeId === 'string' && raw.nodeId.trim() ? raw.nodeId.trim() : undefined
  if (nodeId && !id && artboards?.length !== 1) {
    throw new Error('`nodeId` exports an element of one artboard: pass its artboard as `id`.')
  }
  if (nodeId && !/^\d{1,5}(\.\d{1,5}){0,80}$/.test(nodeId)) {
    throw new Error(
      `The nodeId "${nodeId}" is not an element id from canvas_describe (such as 1.0.2).`,
    )
  }
  const one = id ?? (nodeId ? artboards?.[0] : undefined)
  const file = typeof raw.file === 'string' && raw.file.trim() ? raw.file.trim() : undefined
  if (raw.path !== undefined && typeof raw.path !== 'string') {
    throw new Error('`path` must be a folder inside the project, or an absolute or ~ path.')
  }
  const where = exportDestination(raw.path as string | undefined, format as ExportFormat)
  return {
    format: format as ExportFormat,
    ...(one ? { id: one } : artboards?.length ? { artboards } : {}),
    ...(file ? { file } : {}),
    ...(nodeId ? { nodeId } : {}),
    scale,
    transparent: raw.transparent === true,
    combine: raw.combine !== false,
    folder: where.kind === 'project' ? where.folder : '',
    ...(where.kind === 'project' ? {} : { outside: { kind: where.kind, path: where.path } }),
    overwrite: raw.overwrite === true,
  }
}

type WriteFileAt = NonNullable<ToolProject['writeFileAt']>

const labelOf = (artboard: Pick<ToolArtboard, 'name' | 'group'>) =>
  artboard.group ? `${artboard.group} · ${artboard.name}` : artboard.name

/**
 * The canvas tools over a project of canvas files and, optionally, live editors: create, list,
 * read, describe, apply (with the version check), capture, comments and components. Register
 * them in any agent host; `@canvas4agents/mcp` serves them over MCP.
 *
 * ```ts
 * const tools = createCanvasTools({ project: storeProject(createMemoryStore(docs)) })
 * const result = await tools.find((tool) => tool.name === 'canvas_list')!.run({})
 * ```
 */
export function createCanvasTools(deps: CanvasToolsDeps): CanvasTool[] {
  const { project } = deps
  const live =
    deps.live && project.key !== undefined && deps.live.forProject
      ? deps.live.forProject(project.key)
      : deps.live
  const options = deps.options ?? {}
  const shareLinks = Boolean(deps.editorUrl) && options.editorLink !== 'none'
  const canArrange = project.canArrange === true
  const texts = toolDescriptions({
    ...options,
    arrange: options.arrange ?? canArrange,
    editorLink: shareLinks ? 'share' : 'none',
    designBrief: options.designBrief ?? Boolean(project.designContext),
  })
  const componentsFile = options.componentsFile ?? DEFAULT_COMPONENTS_COLLECTION
  const insertLimit = options.insertLimit ?? DEFAULT_MAX_INSERT_HTML
  const openTimeoutMs = options.openTimeoutMs ?? 20_000
  const editorName = options.editorName ?? 'the editor'
  const builtIn = options.builtInCheck !== false

  const qualified = (file: ToolFile, id: string) =>
    file.qualified === false ? id : qualifyId(file.slug, id)
  const liveRef = (file: ToolFile): string | undefined =>
    file.liveCollection === null ? undefined : (file.liveCollection ?? file.slug)

  /** The live editor's documents of this file, when an editor shows it. */
  const liveStore = async (file: ToolFile): Promise<DocumentStore | undefined> => {
    if (!live?.connected) return undefined
    if (file.liveOnly) return file.store
    const ref = liveRef(file)
    if (ref === undefined) return undefined
    const scoped = (await live.collections()).some((entry) => entry.slug === ref)
      ? await live.collection(ref)
      : undefined
    return scoped && (await scoped.list()).length ? scoped : undefined
  }

  /** The live editor when it shows this file (a write also goes to the file), else the file. */
  const source = async (file: ToolFile): Promise<DocumentStore> => {
    const scoped = await liveStore(file)
    if (!scoped || file.liveOnly) return file.store
    return {
      list: () => scoped.list(),
      get: (id) => scoped.get(id),
      put: async (id, html, putOptions) => {
        const result = await scoped.put(id, html, putOptions)
        if (result.ok) await file.save?.(id, html)
        return result
      },
    }
  }

  const fileList = async () =>
    (await project.files()).map((file) => `${file.name} (${file.slug})`).join(', ')

  /** The file a live editor shows, if it is one of this project's. */
  const shownFile = async (): Promise<ToolFile | undefined> => {
    if (!live?.connected || !live.shown) return undefined
    for (const file of await project.files()) {
      if (liveRef(file) === live.shown || (file.liveOnly && file.slug === live.shown)) return file
    }
    return undefined
  }

  /** The file a live editor shows, else the project's default. */
  const defaultFile = async (): Promise<ToolFile> => (await shownFile()) ?? project.defaultFile()

  const fileFor = async (ref: string | undefined, create = false): Promise<ToolFile> => {
    if (!ref?.trim()) return defaultFile()
    const found = await project.file(ref)
    if (found) return found
    if (create && project.createFile) return project.createFile(ref)
    throw new Error(`No canvas file "${ref}". The files are: ${await fileList()}.`)
  }

  const has = async (file: ToolFile, id: string) =>
    (await file.artboards()).some((artboard) => artboard.id === id) ||
    Boolean(await (await source(file)).get(id))

  /** The file and id of an artboard: by `file`, a qualified id, or the one file that has it. */
  const target = async (input: { id: string; file?: string }) => {
    const files = await project.files()
    // A plain id may contain ":" in a project whose ids are not qualified.
    const flat = files.length === 1 && files[0]?.qualified === false
    const parts: { collection?: string; id: string } = flat ? { id: input.id } : splitId(input.id)
    const ref = input.file ?? parts.collection
    if (ref) return { file: await fileFor(ref), id: parts.id }
    const file = await defaultFile()
    if (await has(file, parts.id)) return { file, id: parts.id }
    const owners: ToolFile[] = []
    for (const other of files) if (await has(other, parts.id)) owners.push(other)
    return { file: owners.length === 1 && owners[0] ? owners[0] : file, id: parts.id }
  }

  /** An artboard id of `file` without its file, from a ref that may be qualified. */
  const localId = (file: ToolFile, ref: unknown): unknown => {
    if (typeof ref !== 'string' || file.qualified === false) return ref
    const parts = splitId(ref.trim())
    if (parts.collection && parts.collection !== file.slug) {
      throw new ArrangeError(
        `"${ref}" is not in the file "${file.name}": artboards are placed within their own file.`,
      )
    }
    return parts.id
  }

  /** A placement with the ids of `file`. */
  const localPlace = (file: ToolFile, place: ArrangePlace): ArrangePlace => ({
    ...place,
    ...(place.below !== undefined ? { below: localId(file, place.below) as string } : {}),
    ...(place.before !== undefined ? { before: localId(file, place.before) as string } : {}),
    ...(place.after !== undefined ? { after: localId(file, place.after) as string } : {}),
  })

  /** The file a qualified id of the moves names, when one does. */
  const fileOfMoves = (moves: readonly ArrangeMove[]): string | undefined => {
    for (const move of moves) {
      if (move.op !== 'move') continue
      const refs = [
        ...(Array.isArray(move.artboards) ? move.artboards : []),
        move.below,
        move.before,
        move.after,
      ]
      for (const ref of refs) {
        if (typeof ref === 'string' && splitId(ref).collection) return splitId(ref).collection
      }
    }
    return undefined
  }

  /** The layout of a file as text: rows top to bottom, the column of each artboard. */
  const layoutText = (file: ToolFile, artboards: readonly ToolArtboard[]): string => {
    const rows = layoutRows(artboards)
    const lines = [
      `file: ${file.name} (${file.slug})`,
      `layoutVersion: ${layoutVersion(artboards)}`,
      `rows: ${rows.length}, top to bottom; columns line up across rows (column 1 is the leftmost), and in a column each artboard shows right under the one above it`,
    ]
    for (const row of rows) {
      lines.push(
        '',
        `row ${row.number}${row.name === undefined ? ' (unnamed)' : ` "${row.name}"`}:`,
      )
      for (const { item, column } of row.cells) {
        lines.push(`  column ${column}: ${qualified(file, item.id)} "${labelOf(item)}"`)
      }
    }
    if (screensOf(artboards).length) {
      lines.push(
        '',
        'The versions of a screen for several platforms share one place: they are drawn side by side in it and move together.',
      )
    }
    if (!rows.length) lines.push('', 'No artboards yet.')
    return lines.join('\n')
  }

  /** For canvas_list: the screen's other versions and which are behind. */
  const screenFields = (
    file: ToolFile,
    artboards: readonly ToolArtboard[],
    versionOf: (id: string) => string | undefined,
    id: string,
  ) => {
    const screen = screenOf(artboards, id)
    if (!screen) return {}
    const versions = screen.members.flatMap((member): ScreenVersion[] => {
      const version = versionOf(member.id)
      return version ? [{ ...member, version }] : []
    })
    const status = screenStatus(versions)
    const names = (ids: readonly string[]) =>
      screen.members
        .filter((member) => member.id !== id && ids.includes(member.id))
        .map((member) => member.platform && PLATFORM_NAMES[member.platform])
        .join(', ')
    const state = [
      ...(status.changed.includes(id) ? [`changed: ${names(status.behind)} without it`] : []),
      ...(status.behind.includes(id) ? [`behind: ${names(status.changed)} changed`] : []),
    ]
    return {
      screen: screen.name,
      otherVersions: Object.fromEntries(
        screen.members.flatMap((member) =>
          member.id === id || !member.platform
            ? []
            : [[member.platform, qualified(file, member.id)]],
        ),
      ),
      screenState: state.join('; ') || 'up to date',
    }
  }

  /** Where each artboard is: `row 2, column 3`. */
  const placesOf = (artboards: readonly ToolArtboard[]) => {
    const places = new Map<string, string>()
    for (const row of layoutRows(artboards)) {
      for (const { item, column } of row.cells) {
        places.set(item.id, `row ${row.number}, column ${column}`)
      }
    }
    return places
  }

  const nameOf = async (file: ToolFile, id: string) => {
    const artboard = (await file.artboards()).find((entry) => entry.id === id)
    return artboard ? labelOf(artboard) : id
  }

  const components = async (): Promise<{ file?: ToolFile; list: ProjectComponent[] }> => {
    const file = await project.file(componentsFile)
    if (!file) return { list: [] }
    return { file, list: await readComponents(await source(file)) }
  }

  const reuse = async (file: ToolFile, html: string) => {
    const library = await components()
    if (!library.file || library.file.slug === file.slug) return []
    return reuseWarnings(html, library.list, { collection: componentsFile })
  }

  /**
   * The built-in check: what the HTML shows and, with an editor open that measures them, corners
   * that do not follow the box around them. What fails is left out: it never fails the call.
   */
  const builtInCheck = async (
    file: ToolFile,
    written: readonly Written[],
  ): Promise<DesignFinding[]> => {
    const measures = live?.connected && live.capabilities.corners ? live : undefined
    const collection = liveRef(file)
    const lists = await Promise.all(
      written.map(async ({ id, html, width }) => {
        const corners = await measures
          ?.corners?.({
            html,
            id,
            ...(width ? { width } : {}),
            ...(collection ? { collection } : {}),
          })
          .catch(() => [])
        let findings = cornerFindings(corners ?? [])
        try {
          findings = [...findings, ...checkHtml(html)]
        } catch {}
        return findings.map((finding) => ({ ...finding, file: file.slug, artboard: id }))
      }),
    )
    return lists.flat()
  }

  /** The design check's lines (and kept findings) for artboards just written. */
  const check = async (file: ToolFile, written: readonly Written[]) => {
    const entries = written.map(({ id, html }) => ({ file, id, html, label: qualified(file, id) }))
    const lines: string[] = []
    const byHost = async () => {
      try {
        return await deps.designCheck?.(entries)
      } catch {
        return undefined
      }
    }
    const [own, found] = await Promise.all([builtIn ? builtInCheck(file, written) : [], byHost()])
    if (builtIn || found) {
      try {
        const findings = entries.flatMap((entry) =>
          locateFindings(
            entry.html,
            [...own, ...(found ?? [])].filter(
              (finding) => finding.file === file.slug && finding.artboard === entry.id,
            ),
          ),
        )
        deps.designFindings?.set(
          project.key ?? '',
          file.slug,
          entries.map((entry) => entry.id),
          findings,
        )
        lines.push(
          ...findingLines(findings, (finding) =>
            entries.length > 1 ? qualified(file, finding.artboard) : '',
          ),
        )
      } catch {}
    }
    if (deps.check) {
      try {
        lines.push(...(await deps.check(entries)))
      } catch {}
    }
    return lines
  }

  /** The address where the user opens the editor on `file`, when it is one to share. */
  const shareUrl = (file: ToolFile) => (shareLinks ? deps.editorUrl?.(file) : undefined)

  /** ` at <url>` when the host gives the editor's address and no live editor shows `file`. */
  const editorLink = (file: ToolFile): string => {
    const url = shareUrl(file)
    if (!url || (live?.connected && live.shown === liveRef(file))) return ''
    return ` at ${url} (share this link with the user if they have not opened it)`
  }

  /** Why the editor cannot do it now, with the address where the user opens it when known. */
  const notOpen = (file: ToolFile) => {
    const url = shareUrl(file)
    return new Error(
      live?.connected
        ? `${capitalize(editorName)} does not show the file "${file.name}". Ask the user to open it${url ? ` (${url})` : ''} and try again.`
        : `${capitalize(editorName)} is not connected. Ask the user to open it${url ? ` (${url})` : deps.editorUrl ? '' : ' with its live session on'} and try again.`,
    )
  }

  /** The live editors once one shows this file, opening the editor on it when it can. */
  const liveOn = async (file: ToolFile): Promise<LiveEditors> => {
    if (!live) throw notOpen(file)
    if (await liveStore(file)) return live
    if (deps.openEditor) {
      await project.setOpen?.(file.slug)
      await deps.openEditor(file)
      const until = Date.now() + openTimeoutMs
      while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, 250))
        if (await liveStore(file)) return live
      }
    }
    throw notOpen(file)
  }

  /** Runs a call between its start and end activity events. */
  async function track<T>(
    call: ToolCall,
    file: ToolFile | undefined,
    event: Omit<ToolActivity, 'phase' | 'ok' | 'file'>,
    run: () => Promise<T>,
    end?: (result: T) => { ok: boolean; event?: Partial<ToolActivity> },
  ): Promise<T> {
    const notify = deps.onActivity
    const where = file ? { file: file.slug } : {}
    notify?.({ ...event, ...where, phase: 'start' }, call)
    let ok = false
    let after: Partial<ToolActivity> = {}
    try {
      const result = await run()
      const outcome = end?.(result) ?? { ok: true }
      ok = outcome.ok
      after = outcome.event ?? {}
      return result
    } finally {
      notify?.({ ...event, ...after, ...where, phase: 'end', ok }, call)
    }
  }

  /** A file's comments: the live editor's when it shows the file, else the saved ones. */
  const commentsOf = async (file: ToolFile): Promise<LiveComment[]> => {
    if (live?.capabilities.comments && (await liveStore(file))) {
      const ref = file.liveOnly ? (file.qualified === false ? undefined : file.slug) : liveRef(file)
      return live.comments().flatMap((comment) => {
        if (ref === undefined) return comment.documentId.includes(':') ? [] : [comment]
        const parts = splitId(comment.documentId)
        return parts.collection === ref ? [{ ...comment, documentId: parts.id }] : []
      })
    }
    return (await file.comments?.()) ?? []
  }

  const tools: CanvasTool[] = []
  const add = (
    name: CanvasToolName,
    run: CanvasTool['run'],
    extra: Pick<CanvasTool, 'readOnly' | 'streamsInput'> = {},
  ) =>
    tools.push({
      name,
      title: TITLES[name],
      description: texts[name],
      input: name === 'canvas_create' && !canArrange ? createInputWithoutPlace : TOOL_INPUTS[name],
      run,
      ...extra,
    })

  if (project.canCreate !== false)
    add(
      'canvas_create',
      async (input, call = {}) => {
        let parsed: ReturnType<typeof parseCreateInput>
        let file: ToolFile
        try {
          parsed = parseCreateInput(input)
          // Proposals go in the file of the design they start from.
          const start = parsed.basedOn ?? parsed.versionOf
          const currentFile = start !== undefined ? splitId(start).collection : undefined
          file = await fileFor(parsed.file ?? currentFile, true)
          if (!file.create)
            throw new Error(`The file "${file.name}" cannot get new artboards here.`)
          if ((parsed.screen || parsed.versionOf) && !file.syncScreen) {
            throw new Error(`The file "${file.name}" cannot keep versions of a screen.`)
          }
          if (parsed.place && !file.arrange) {
            throw new Error(
              `The file "${file.name}" has no layout to place artboards in: leave out below, before, after and row.`,
            )
          }
        } catch (error) {
          deps.onCreateFailed?.(call)
          throw error
        }
        const { group } = parsed
        const create = file.create.bind(file)
        const placeFile = file
        let place: ArrangePlace | undefined
        let artboards = parsed.artboards
        let versions: Parameters<NonNullable<ToolFile['create']>>[3]
        try {
          place = parsed.place ? localPlace(placeFile, parsed.place) : undefined
          if (parsed.screen) versions = { screen: parsed.screen }
          if (parsed.versionOf) {
            versions = {
              versionOf: localId(placeFile, parsed.versionOf) as string,
              ...(parsed.currentPlatform ? { currentPlatform: parsed.currentPlatform } : {}),
            }
          }
          if (parsed.basedOn !== undefined) {
            const basedOn = localId(placeFile, parsed.basedOn) as string
            const listed = await placeFile.artboards()
            if (!listed.some((artboard) => artboard.id === basedOn)) {
              throw new Error(
                `\`basedOn\`: no artboard "${basedOn}" in the file "${placeFile.name}". Pass the id of the current design from canvas_list, or leave it out.`,
              )
            }
            artboards = artboards.map((artboard) => ({ ...artboard, basedOn }))
            // Beside the design; under it when it is one of a screen's versions.
            if (!place && placeFile.arrange) {
              place = screenOf(listed, basedOn) ? { below: basedOn } : { after: basedOn }
            }
          }
        } catch (error) {
          deps.onCreateFailed?.(call)
          throw error
        }
        const created = await track(
          call,
          file,
          {
            action: 'create',
            label: createLabel(
              group,
              artboards.map((artboard) => artboard.name),
            ),
          },
          async () => {
            try {
              const made = versions
                ? await create(artboards, group, place, versions)
                : place
                  ? await create(artboards, group, place)
                  : await create(artboards, group)
              // Before the end events, so an editor swaps its placeholders in place.
              deps.onCreated?.(call, file, made)
              return made
            } catch (error) {
              deps.onCreateFailed?.(call)
              throw error
            }
          },
          ([first]) => ({
            ok: true,
            event: first ? { artboard: first.id, label: `Creating ${labelOf(first)}` } : {},
          }),
        )
        // One more end event per further variation: an editor places each at its cursor.
        for (const artboard of created.slice(1)) {
          deps.onActivity?.(
            {
              file: file.slug,
              action: 'create',
              artboard: artboard.id,
              label: `Creating ${labelOf(artboard)}`,
              phase: 'end',
              ok: true,
            },
            call,
          )
        }
        await project.setOpen?.(file.slug)
        await deps.openEditor?.(file, created)
        const warnings = await reuse(file, artboards.map((artboard) => artboard.html).join('\n'))
        const checked = await check(
          file,
          created.map((artboard, index) => ({
            id: artboard.id,
            html: artboards[index]?.html ?? '',
            width: artboards[index]?.width,
          })),
        )
        const places = canArrange && file.arrange ? placesOf(await file.artboards()) : undefined
        const brief = await project.designContext?.().catch(() => undefined)
        const notes = [
          ...(brief && !brief.design
            ? [briefLine(brief, options.briefSetup ? { setup: options.briefSetup } : {})]
            : []),
          ...((await deps.createNotes?.(file)) ?? []),
        ]
        return json(
          [
            `Created ${created.length} artboard${created.length === 1 ? '' : 's'} in the canvas file "${file.name}"${file.location ? ` (files in ${file.location})` : ''}:`,
            ...created.map((artboard) => {
              const at = places?.get(artboard.id)
              return `- ${qualified(file, artboard.id)}: ${labelOf(artboard)}${at ? ` (${at})` : ''}`
            }),
            ...(warnings.length
              ? ['', 'Project components not reused:', ...warnings.map((line) => `- ${line}`)]
              : []),
            ...(checked.length ? ['', ...checked] : []),
            ...(notes.length ? ['', ...notes] : []),
            '',
            `The user sees them in ${editorName}${editorLink(file)}. Wait for their feedback; change an artboard with canvas_describe and canvas_apply.`,
          ].join('\n'),
        )
      },
      { streamsInput: true },
    )

  add(
    'canvas_list',
    async (input, call = {}) => {
      const { file: ref } = (input ?? {}) as { file?: string }
      return track(call, undefined, callLabel('list'), async () => {
        const files = ref ? [await fileFor(ref)] : await project.files()
        const fallback = await defaultFile()
        const listed = []
        const shown = await shownFile()
        for (const file of files) {
          const store = await source(file)
          const documents = new Map((await store.list()).map((document) => [document.id, document]))
          const order = await file.artboards()
          const known = new Set(order.map((artboard) => artboard.id))
          const extra = [...documents.values()]
            .filter((document) => !known.has(document.id))
            .map((document) => ({ id: document.id, name: document.name ?? document.id }))
          const artboards = [...order, ...extra].flatMap((artboard: ToolArtboard) => {
            const document = documents.get(artboard.id)
            if (!document) return []
            return [
              {
                id: qualified(file, artboard.id),
                name: artboard.name,
                ...(artboard.group ? { group: artboard.group } : {}),
                ...(artboard.caption ? { caption: artboard.caption } : {}),
                ...(artboard.basedOn ? { basedOn: qualified(file, artboard.basedOn) } : {}),
                ...(artboard.platform ? { platform: artboard.platform } : {}),
                ...screenFields(file, order, (id) => documents.get(id)?.version, artboard.id),
                version: document.version,
                editedBy: document.editedBy,
                bytes: document.bytes,
              },
            ]
          })
          listed.push({
            file: file.slug,
            name: file.name,
            ...(canArrange && file.arrange ? { layoutVersion: layoutVersion(order) } : {}),
            artboards,
          })
        }
        const url = shareUrl(shown ?? fallback)
        return json({
          ...(live
            ? {
                editor: shown
                  ? `open on the file "${shown.name}"`
                  : live.connected
                    ? 'open on another project'
                    : 'closed',
              }
            : {}),
          ...(url ? { editorUrl: url } : {}),
          defaultFile: fallback.slug,
          files: listed,
        })
      })
    },
    { readOnly: true },
  )

  add(
    'canvas_read',
    async (input, call = {}) => {
      const { file, id } = await target(input as { id: string; file?: string })
      return track(
        call,
        file,
        { ...callLabel('read', await nameOf(file, id)), artboard: id },
        async () => {
          const result = await read(await source(file), id)
          if (!result.ok) throw new Error(`${result.message} (file "${file.name}")`)
          const { ok: _ok, ...rest } = result
          return json({ ...rest, id: qualified(file, id), file: file.name })
        },
      )
    },
    { readOnly: true },
  )

  add(
    'canvas_describe',
    async (input, call = {}) => {
      const { root, maxNodes, maxDepth } = input as {
        root?: string
        maxNodes?: number
        maxDepth?: number
      }
      const { id: ref, file: fileRef } = (input ?? {}) as { id?: unknown; file?: string }
      if (ref === undefined || ref === null || ref === '') {
        if (!canArrange)
          throw new Error('Pass `id`: the artboard to describe (ids from canvas_list).')
        const file = await fileFor(fileRef)
        return track(call, file, callLabel('layout'), async () =>
          json(layoutText(file, await file.artboards())),
        )
      }
      const { file, id } = await target(input as { id: string; file?: string })
      const event = {
        ...callLabel('describe', await nameOf(file, id)),
        artboard: id,
        ...(root ? { target: { nodeId: root } } : {}),
      }
      return track(call, file, event, async () => {
        const document = await (await source(file)).get(id)
        if (!document) {
          throw new Error(
            `No artboard "${id}" in the file "${file.name}". List them with canvas_list.`,
          )
        }
        const outline = describe(document.html, {
          ...(root ? { root } : {}),
          ...(maxNodes ? { maxNodes } : {}),
          ...(maxDepth !== undefined ? { maxDepth } : {}),
        })
        const header = [
          `id: ${qualified(file, id)}`,
          `version: ${document.version}`,
          `editedBy: ${document.editedBy}`,
          `elements: ${outline.count}${outline.truncated ? ' (truncated)' : ''}`,
        ].join('\n')
        return json(`${header}\n\n${outline.text}`)
      })
    },
    { readOnly: true },
  )

  add('canvas_apply', async (input, call = {}) => {
    const { baseVersion, operations, caption, synced } = input as {
      baseVersion: string
      operations: Operation[]
      caption?: unknown
      synced?: unknown
    }
    const { file, id } = await target(input as { id: string; file?: string })
    const store = await source(file)
    // A dry run on the current HTML names the element the cursor goes to before the write.
    const current = await store.get(id)
    const dry = current ? applyOperations(current.html, operations) : undefined
    const applied = dry?.ok ? dry.applied : undefined
    const event = {
      action: 'edit' as const,
      artboard: id,
      label: editLabel(operations, applied, await nameOf(file, id)),
      ...(applied?.[0]?.nodeId ? { target: { nodeId: applied[0].nodeId } } : {}),
    }
    const result = await track(
      call,
      file,
      event,
      () =>
        apply(store, id, operations, {
          baseVersion,
          ...(options.maxHtmlBytes ? { maxHtmlBytes: options.maxHtmlBytes } : {}),
        }),
      (outcome) => ({ ok: outcome.status === 'ok' }),
    )
    if (result.status === 'ok' && typeof caption === 'string') await file.setCaption?.(id, caption)
    const warnings = result.status === 'ok' ? await reuse(file, addedHtml(operations)) : []
    const written = result.status === 'ok' ? await store.get(id) : undefined
    const checked = written ? await check(file, [{ id, html: written.html }]) : []
    const screen = written ? screenOf(await file.artboards(), id) : undefined
    let behind: string | undefined
    if (written && screen && result.status === 'ok') {
      const versions: Record<string, string> = {}
      for (const member of screen.members) {
        const version = (await store.get(member.id))?.version
        if (version) versions[member.id] = version
      }
      if (synced === true) await file.syncScreen?.(id, { ids: [id], versions })
      // What is left to do, after this change and what `synced` settled.
      const now = screenOf(await file.artboards(), id)?.members ?? []
      const status = screenStatus(
        now.flatMap((member) => {
          const version = versions[member.id]
          return version ? [{ ...member, version }] : []
        }),
      )
      const others = now.filter((member) => member.id !== id && status.behind.includes(member.id))
      if (others.length) {
        const list = others.map(
          (member) =>
            `${member.platform ? PLATFORM_NAMES[member.platform] : member.name} (${qualified(file, member.id)})`,
        )
        behind = `Still behind on this screen: ${list.join(', ')}. The user sees it. Update them too when they asked for every version, else tell them.`
      }
    }
    return json(
      {
        ...result,
        ...(warnings.length ? { warnings } : {}),
        ...(checked.length ? { designCheck: checked } : {}),
        ...(behind ? { screen: behind } : {}),
      },
      result.status !== 'ok',
    )
  })

  if (canArrange) {
    add('canvas_arrange', async (input, call = {}) => {
      const request = parseArrangeInput(input)
      const files = await project.files()
      // A plain id may contain ":" in a project whose ids are not qualified.
      const flat = files.length === 1 && files[0]?.qualified === false
      const file = await fileFor(request.file ?? (flat ? undefined : fileOfMoves(request.moves)))
      const arrangeFile = file.arrange?.bind(file)
      if (!arrangeFile) throw new Error(`The file "${file.name}" cannot be arranged here.`)
      let moves: ArrangeMove[]
      try {
        moves = request.moves.map((move) =>
          move.op === 'move'
            ? {
                ...localPlace(file, move),
                op: 'move',
                artboards: Array.isArray(move.artboards)
                  ? (move.artboards.map((ref) => localId(file, ref)) as string[])
                  : move.artboards,
              }
            : move,
        )
      } catch (error) {
        if (error instanceof ArrangeError) return json(error.message, true)
        throw error
      }
      const single =
        moves.length === 1 && moves[0]?.op === 'move' && moves[0].artboards?.length === 1
          ? (moves[0].artboards[0] as string)
          : undefined
      const event = {
        ...callLabel('arrange', single ? await nameOf(file, single) : undefined),
        ...(single ? { artboard: single } : {}),
      }
      type Outcome = { ok: boolean; text: string }
      const outcome = await track<Outcome>(
        call,
        file,
        event,
        async () => {
          try {
            const result = await arrangeFile(moves, request.baseVersion)
            const layout = layoutText(file, result.artboards)
            return result.ok
              ? { ok: true, text: `Arranged. The layout now:\n\n${layout}` }
              : {
                  ok: false,
                  text: `conflict: the layout changed since ${request.baseVersion} (the user moved, added or deleted artboards). Nothing moved. Arrange again from this layout:\n\n${layout}`,
                }
          } catch (error) {
            if (!(error instanceof ArrangeError)) throw error
            const layout = layoutText(file, await file.artboards())
            return { ok: false, text: `${error.message} Nothing moved. The layout:\n\n${layout}` }
          }
        },
        (result) => ({ ok: result.ok }),
      )
      return json(outcome.text, !outcome.ok)
    })
  }

  add(
    'canvas_capture',
    async (input, call = {}) => {
      const options = parseCaptureInput(input)
      const { file, id } = await target(input as { id: string; file?: string })
      if (!(await has(file, id))) {
        throw new Error(
          `No artboard "${id}" in the file "${file.name}". List them with canvas_list.`,
        )
      }
      return track(
        call,
        file,
        { ...callLabel('capture', await nameOf(file, id)), artboard: id },
        async () => {
          if (deps.capture && !(await liveStore(file))) {
            const image = await deps.capture(file, id, options)
            if (image) {
              return { text: captureText(qualified(file, id), image, options.times), image }
            }
          }
          const editors = await liveOn(file)
          if (!editors.capabilities.capture) {
            throw new Error(`${capitalize(editorName)} cannot capture images.`)
          }
          const ref = file.liveOnly
            ? file.qualified === false
              ? id
              : qualifyId(file.slug, id)
            : qualifyId(liveRef(file), id)
          const image = await editors.capture(ref, options)
          return { text: captureText(qualified(file, id), image, options.times), image }
        },
      )
    },
    { readOnly: true },
  )

  const writeFile = project.writeFile?.bind(project)
  const writeFileAt = project.writeFileAt?.bind(project)
  if (writeFile) {
    add('canvas_export', async (input, call = {}) => {
      const request = parseExportInput(input)
      const { outside } = request
      if (outside && !writeFileAt) {
        throw new Error(
          `The path "${outside.path}" is not inside the project, and this server writes exports only there: pass a folder relative to the project, such as "${DEFAULT_EXPORT_FOLDER}".`,
        )
      }
      const within = request.file ? { file: request.file } : {}
      const picked: { file: ToolFile; id: string }[] = []
      if (request.id) picked.push(await target({ id: request.id, ...within }))
      else if (request.artboards) {
        for (const ref of request.artboards) picked.push(await target({ id: ref, ...within }))
      } else {
        const file = await fileFor(request.file)
        for (const artboard of await file.artboards()) picked.push({ file, id: artboard.id })
        if (!picked.length) throw new Error(`The file "${file.name}" has no artboards to export.`)
      }
      for (const { file, id } of picked) {
        if (!(await has(file, id))) {
          throw new Error(
            `No artboard "${id}" in the file "${file.name}". List them with canvas_list.`,
          )
        }
      }
      const count = request.format === 'pdf' && request.combine ? 1 : picked.length
      if (outside?.kind === 'file' && count > 1) {
        throw new Error(
          `The path "${outside.path}" names one file, but this export makes ${count}: pass a folder (such as "~/Desktop"), or export one artboard.`,
        )
      }
      const first = picked[0] as { file: ToolFile; id: string }
      const oneFile = picked.every((entry) => entry.file === first.file)
      const event = {
        ...callLabel(
          'export',
          picked.length === 1 ? await nameOf(first.file, first.id) : `${picked.length} artboards`,
        ),
        ...(picked.length === 1 ? { artboard: first.id } : {}),
        ...(request.nodeId ? { target: { nodeId: request.nodeId } } : {}),
      }
      return track(call, oneFile ? first.file : undefined, event, async () => {
        const { format, nodeId, scale } = request
        const element = nodeId ? `-${nodeId.replace(/\./g, '-')}` : ''
        const files: { name: string; data: Uint8Array; size?: string }[] = []
        const missing = new Set<string>()
        if (format === 'html' || format === 'component') {
          for (const { file, id } of picked) {
            const document = await (await source(file)).get(id)
            if (!document) throw new Error(`No artboard "${id}" in the file "${file.name}".`)
            const html =
              format === 'component'
                ? componentCode(document.html, nodeId)
                : nodeId
                  ? elementDocument(document.html, nodeId)
                  : document.html
            if (html === undefined) {
              throw new Error(
                `No element ${nodeId} in ${qualified(file, id)}: find its id with canvas_describe.`,
              )
            }
            files.push({
              name: `${exportBaseName(await nameOf(file, id))}${element}${exportEnding(format)}`,
              data: new TextEncoder().encode(html),
            })
          }
        } else {
          const rendered: {
            name: string
            data: Uint8Array
            width: number
            height: number
            pageWidth: number
            pageHeight: number
            duration?: number
          }[] = []
          for (const { file, id } of picked) {
            const editors = await liveOn(file)
            if (!editors.capabilities.export || !editors.exportArtboard) {
              throw new Error(
                `${capitalize(editorName)} cannot export files: update it (canvas4agents 0.3.0-alpha.12 or later). An HTML export needs no editor.`,
              )
            }
            const ref = file.liveOnly
              ? file.qualified === false
                ? id
                : qualifyId(file.slug, id)
              : qualifyId(liveRef(file), id)
            const out = await editors.exportArtboard(ref, {
              format: format === 'pdf' ? 'png' : format,
              scale,
              ...(nodeId ? { nodeId } : {}),
              ...(['png', 'webp', 'animated-svg'].includes(format) && request.transparent
                ? { transparent: true }
                : {}),
            })
            if (isAnimatedFormat(format) && out.mimeType !== EXPORT_MIME[format]) {
              throw new Error(
                `${capitalize(editorName)} is an older version that cannot export animations: reload or update it.`,
              )
            }
            for (const url of out.missing ?? []) missing.add(url)
            rendered.push({
              name: exportBaseName(await nameOf(file, id)),
              data: fromBase64(out.data),
              width: out.width,
              height: out.height,
              pageWidth: out.pageWidth,
              pageHeight: out.pageHeight,
              ...(out.duration ? { duration: out.duration } : {}),
            })
          }
          if (format === 'pdf') {
            const pages = rendered.map((page) => ({
              png: page.data,
              width: page.pageWidth,
              height: page.pageHeight,
            }))
            if (request.combine && rendered.length > 1) {
              const title = oneFile ? first.file.name : 'Canvas'
              files.push({
                name: `${exportBaseName(title, 'canvas')}.pdf`,
                data: await createPdf(pages, { title }),
                size: `${rendered.length} artboards`,
              })
            } else {
              for (const [index, page] of rendered.entries()) {
                files.push({
                  name: `${page.name}${element}.pdf`,
                  data: await createPdf([pages[index] as (typeof pages)[number]], {
                    title: page.name,
                  }),
                  size: `${Math.round(page.pageWidth)}x${Math.round(page.pageHeight)} px`,
                })
              }
            }
          } else {
            for (const page of rendered) {
              files.push({
                name: `${page.name}${element}${format === 'png' && scale === 2 ? '@2x' : ''}${exportEnding(format)}`,
                data: page.data,
                size: `${page.width}x${page.height} px${page.duration ? `, ${(page.duration / 1000).toFixed(1)} s` : ''}`,
              })
            }
          }
        }
        const names = uniqueNames(files.map((entry) => entry.name))
        const written: string[] = []
        for (const [index, entry] of files.entries()) {
          const name = names[index] as string
          const { overwrite } = request
          const where = !outside
            ? await writeFile(`${request.folder ? `${request.folder}/` : ''}${name}`, entry.data, {
                overwrite,
              })
            : outside.kind === 'file'
              ? await (writeFileAt as WriteFileAt)(outside.path, entry.data, { overwrite })
              : await (writeFileAt as WriteFileAt)(joinOutside(outside.path, name), entry.data, {
                  overwrite,
                  numbered: true,
                })
          written.push(`- ${where}${entry.size ? ` (${entry.size})` : ''}`)
        }
        return json(
          [
            `Exported ${written.length} file${written.length === 1 ? '' : 's'}:`,
            ...written,
            ...(missing.size
              ? [
                  '',
                  `Not embedded (the server does not allow it, or too large), so missing from the image: ${[...missing].slice(0, 5).join(', ')}${missing.size > 5 ? ` and ${missing.size - 5} more` : ''}.`,
                ]
              : []),
          ].join('\n'),
        )
      })
    })
  }

  add(
    'canvas_comments',
    async (input, call = {}) => {
      const {
        artboard,
        includeResolved,
        file: ref,
      } = (input ?? {}) as {
        artboard?: string
        file?: string
        includeResolved?: boolean
      }
      const files = await project.files()
      const flat = files.length === 1 && files[0]?.qualified === false
      const parts: { collection?: string; id: string } | undefined = artboard
        ? flat
          ? { id: artboard }
          : splitId(artboard)
        : undefined
      const named = ref ?? parts?.collection
      const one = named ? await fileFor(named) : undefined
      const event =
        one && parts
          ? { ...callLabel('comments', await nameOf(one, parts.id)), artboard: parts.id }
          : callLabel('comments')
      return track(call, one, event, async () => {
        const comments = []
        for (const file of one ? [one] : files) {
          for (const { documentId, collection: _collection, ...comment } of await commentsOf(
            file,
          )) {
            if (parts && documentId !== parts.id) continue
            if (!includeResolved && comment.resolved) continue
            comments.push({ artboard: qualified(file, documentId), ...comment })
          }
        }
        return json({ comments })
      })
    },
    { readOnly: true },
  )

  add('canvas_reply_comment', async (input, call = {}) => {
    const {
      commentId,
      body,
      file: ref,
    } = input as {
      commentId: string
      body: string
      file?: string
    }
    let file = ref ? await fileFor(ref) : undefined
    if (!file) {
      for (const candidate of await project.files()) {
        if ((await commentsOf(candidate)).some((comment) => comment.id === commentId)) {
          file = candidate
        }
      }
    }
    file ??= await defaultFile()
    const target = file
    // The live editor answers for the file it shows; the saved comments for any other.
    const shown = Boolean(live?.capabilities.comments && (await liveStore(target)))
    // The cursor goes to the commented element.
    const comment = (await commentsOf(target)).find((entry) => entry.id === commentId)
    const event = {
      ...callLabel('reply'),
      ...(comment ? { artboard: comment.documentId } : {}),
      ...(comment?.nodeId ? { target: { nodeId: comment.nodeId } } : {}),
    }
    const missing = () =>
      new Error(
        `No comment "${commentId}" in the file "${target.name}". List them with canvas_comments.`,
      )
    return track(call, target, event, async () => {
      if (shown && live && (await live.replyComment(commentId, body))) return json('Replied.')
      if (target.replyComment) {
        if (await target.replyComment(commentId, body)) return json('Replied.')
        throw missing()
      }
      if (shown) throw missing()
      const editors = await liveOn(target)
      if (!editors.capabilities.comments) {
        throw new Error(`${capitalize(editorName)} does not share comments.`)
      }
      if (!(await editors.replyComment(commentId, body))) throw missing()
      return json('Replied.')
    })
  })

  add(
    'canvas_components',
    async (_input, call = {}) =>
      track(call, undefined, callLabel('components'), async () => {
        const { file, list } = await components()
        if (!file || !list.length) {
          return json(
            file
              ? `The canvas file "${file.name}" has no marked components yet: mark each one with data-component="<Name>" (uppercase first letter) and data-variant.`
              : `This project has no "${componentsFile}" canvas file yet. Build it from the code: canvas_create with file "${componentsFile}" (see this tool's description).`,
          )
        }
        return json({
          file: file.name,
          components: list.map((component) => ({
            name: component.name,
            variants: component.variants.map((variant) => ({
              variant: variant.variant,
              artboard: qualified(file, variant.artboard),
              bytes: variant.html.length,
              ...(variant.html.length > insertLimit
                ? {
                    note: `Over the editor's ${insertLimit}-character insert limit: the user cannot insert it from the Insert panel.`,
                  }
                : {}),
              html: variant.html,
            })),
          })),
        })
      }),
    { readOnly: true },
  )

  const designContext = project.designContext?.bind(project)
  if (designContext) {
    add(
      'canvas_design_context',
      async (_input, call = {}) =>
        track(call, undefined, callLabel('context'), async () => {
          const { design, product, extra } = await designContext()
          const view = (brief: BriefSummary | undefined) =>
            brief
              ? {
                  path: brief.path,
                  sections: brief.sections,
                  summary: brief.summary,
                  ...(brief.truncated ? { truncated: true } : {}),
                }
              : null
          return json({
            design: view(design),
            product: view(product),
            guidance: briefLine(
              { ...(design ? { design } : {}), ...(product ? { product } : {}) },
              options.briefSetup ? { setup: options.briefSetup } : {},
            ),
            ...extra,
          })
        }),
      { readOnly: true },
    )
  }

  return tools
}

/** canvas_create's input without the placement fields, for a project without a layout. */
const createInputWithoutPlace: JsonSchema = (() => {
  const schema = TOOL_INPUTS.canvas_create as { properties: Record<string, unknown> }
  const properties = { ...schema.properties }
  for (const key of Object.keys(PLACE)) delete properties[key]
  return { ...schema, properties }
})()

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
