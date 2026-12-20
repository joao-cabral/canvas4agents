/// <reference types="node" />
import { spawn } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  type CanvasFile,
  COMPONENTS_FILE,
  exportFileOf,
  exportFolderLeavesProject,
  isArtboardId,
  isFileSlug,
  listExports,
  OutsideProjectError,
  type Project,
  saveExport,
  serveActivity,
  type Workspace,
} from '@canvas4agents/workspace'
import { DEFAULT_MAX_INSERT_HTML } from 'canvas4agents'
import {
  type ActivityHub,
  artboardStyles,
  type DesignFindings,
  type DraftTracker,
  readComponents,
} from 'canvas4agents/agent'
import { exportFileName } from 'canvas4agents/export'
import {
  BLANK_ARTBOARD,
  STUDIO_DOCUMENT_LIMIT,
  STUDIO_EXPORT_LIMIT,
  STUDIO_MESSAGE_LIMIT,
  type StudioFile,
} from '../api.js'

/** The built Studio app this package ships (`dist/app`, next to `dist/server`). */
export const STUDIO_APP_ROOT = fileURLToPath(new URL('../app/', import.meta.url))

export type StudioHandlerOptions = {
  /** The projects the Studio shows (each opened with `workspace.open(directory)`). */
  workspace: Workspace
  /** The live hub's port on this machine, for the app's `useAgentSession`. */
  hubPort?: () => number | undefined
  /** Why the live hub is not running, shown by the app. */
  hubError?: () => string | undefined
  /** The agent's activity (`GET .../activity`) and how to stop it (`POST .../stop`). */
  activity?: ActivityHub
  /** Artboards being written, sent with the activity. */
  drafts?: DraftTracker
  /**
   * The latest design-check findings (the canvas tools' `designFindings`): the state gives the
   * shown file's, and the Studio shows them on the artboards.
   */
  designFindings?: DesignFindings
  /** A message from the page for the host (`POST /api/message`, a JSON object). */
  onMessage?: (message: Record<string, unknown>) => void
  /**
   * Routes of the host, tried first: answer the request and return `true`, or `false` to let the
   * Studio handle it. Same host and origin checks as the Studio's routes.
   */
  routes?: (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ) => boolean | Promise<boolean>
  /**
   * Opening an export, or showing it in its folder, on this machine (`POST
   * /api/exports/<project>/open` and `/reveal`, for files of the project's export folder only):
   * `true` runs the system's opener (`open` and `open -R` on macOS, `explorer` on Windows,
   * `xdg-open` elsewhere, on the folder to reveal); a function does it its own way. Off by
   * default: only a server on the person's own machine should open things there.
   */
  openExports?: boolean | ((file: string, how: 'open' | 'reveal') => void | Promise<void>)
  /** Folder of the app's static files. Default: the app this package ships. */
  appRoot?: string
  /**
   * The address the server answers on (`http://127.0.0.1:<port>/`): requests naming another host
   * are refused, so a site whose name resolves to this machine (DNS rebinding) cannot read the
   * artboards, and its origin is the one allowed to change things. Without it, any host is
   * accepted and the origin allowed is `http://<Host>`.
   */
  origin?: () => string | undefined
  /**
   * Page origins also allowed to change things (`POST`, `PUT`, `PATCH`, `DELETE`, opening an
   * export included), such as `http://localhost:5173`: a host whose page, served from another
   * address, reaches these routes through its own server (a proxy that passes `Origin` on). No
   * CORS headers are sent, so a page of another origin cannot call this server directly.
   */
  allowedOrigins?: readonly string[] | (() => readonly string[])
  /** A route failed (answered `500`): for the host's log. */
  onError?: (error: unknown, request: IncomingMessage) => void
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
}

/**
 * A request listener serving the Studio app and its API (`StudioApi` over HTTP). It never rejects
 * and answers every request: a route that fails answers `400` (a body that is not the JSON object
 * expected), `403` (another origin, a path out of the project), `404`, `413` (too large), `415`
 * (a body of the wrong type) or `500` with a short message, never a stack.
 *
 * Changes (any method but `GET` and `HEAD`) need an `Origin`: the Studio server's own
 * ({@link StudioHandlerOptions.origin}, else `http://<Host>`) or one of
 * {@link StudioHandlerOptions.allowedOrigins}. Browsers send it with every such request, so a
 * page of another site cannot change anything, and a request without it (a program, which can
 * reach the files anyway) is refused too, as nothing but the page needs these routes. JSON bodies
 * need `content-type: application/json` and an export's bytes a type a form cannot send, so a
 * browser asks first (a preflight this server never grants) before sending them from elsewhere.
 */
export function createStudioHandler(
  options: StudioHandlerOptions,
): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
  const appRoot = path.resolve(options.appRoot ?? STUDIO_APP_ROOT)
  return async (req, res) => {
    try {
      // Every route's promise is awaited here, so whatever fails is answered below.
      await route(options, appRoot, req, res)
    } catch (error) {
      await answerError(options, req, res, error)
    }
  }
}

async function route(
  options: StudioHandlerOptions,
  appRoot: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const { workspace } = options
  const url = new URL(req.url ?? '/', 'http://127.0.0.1')
  const origin = options.origin?.()
  if (origin && req.headers.host !== new URL(origin).host) return json(res, 421, { error: 'host' })
  if (req.method !== 'GET' && req.method !== 'HEAD' && !allowedOrigin(options, req)) {
    throw new HttpError(403, 'origin')
  }
  if (options.routes && (await options.routes(req, res, url))) return
  const pathname = url.pathname

  if (pathname === '/api/state' && req.method === 'GET') {
    return json(
      res,
      200,
      await state(
        options,
        url.searchParams.get('project') ?? url.searchParams.get('canvas'),
        url.searchParams.get('file'),
      ),
    )
  }
  if (pathname === '/api/message' && req.method === 'POST') {
    const message = await readJson(req, STUDIO_MESSAGE_LIMIT)
    if (!options.onMessage) return json(res, 404, { error: 'no host' })
    options.onMessage(message)
    return void res.writeHead(204).end()
  }

  const exported = /^\/api\/exports\/([0-9a-f]{12})(?:\/(open|reveal))?$/.exec(pathname)
  if (exported) {
    const project = workspace.byKey(exported[1] ?? '')
    if (!project) return drained(req, res, 404, { error: 'unknown project' })
    return exportsRoute(options, project.directory, exported[2], req, res, url)
  }

  const match = /^\/api\/canvases\/([0-9a-f]{12})\/([a-z]+)(?:\/([^/]+))?$/.exec(pathname)
  if (match) {
    const [, key = '', action = '', rest] = match
    const part = rest === undefined ? undefined : decodePath(rest)
    if (action === 'files' || action === 'open' || action === 'components') {
      const project = workspace.byKey(key)
      if (!project) return json(res, 404, { error: 'canvas' })
      await project.sync(0)
      return filesRoute(project, action, part, req, res)
    }
    if (action === 'activity' || action === 'stop') {
      if (!workspace.byKey(key) || !options.activity) return json(res, 404, { error: 'canvas' })
      if (action === 'activity' && req.method === 'GET' && part === undefined) {
        return serveActivity(options.activity, key, req, res, {
          ...(options.drafts ? { drafts: options.drafts } : {}),
        })
      }
      if (action === 'stop' && req.method === 'POST' && part === undefined) {
        return json(res, 200, { stopped: await options.activity.stop(key) })
      }
      return json(res, 405, { error: 'method' })
    }
    const file = await fileFor(workspace, key)
    if (!file) return json(res, 404, { error: 'canvas' })
    if (
      (action === 'keep' || action === 'restore') &&
      req.method === 'POST' &&
      part === undefined
    ) {
      return action === 'keep' ? keepRoute(file, req, res) : restoreRoute(file, req, res)
    }
    if (action === 'comments' && part === undefined) {
      if (req.method === 'GET') return json(res, 200, { comments: await file.comments() })
      if (req.method === 'PUT') {
        const list = ((await readJson(req, STUDIO_DOCUMENT_LIMIT)) as { comments?: unknown })
          .comments
        if (!Array.isArray(list)) return json(res, 400, { error: 'comments must be an array' })
        await file.saveComments(list)
        return void res.writeHead(204).end()
      }
      return json(res, 405, { error: 'method' })
    }
    if (action === 'artboards') {
      if (part === undefined) {
        if (req.method === 'POST') return createRoute(file, req, res)
        return json(res, 405, { error: 'method' })
      }
      if (!isArtboardId(part)) return json(res, 404, { error: 'not found' })
      return artboardRoute(file, part, req, res)
    }
    return json(res, 404, { error: 'not found' })
  }

  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(appRoot, pathname, res)
  json(res, 404, { error: 'not found' })
}

/** An answer a route gives by throwing: the status and the short message sent. */
class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/**
 * Answers a request whose route failed: {@link HttpError}'s status, `403` for a path out of the
 * project, else `500` (told to `onError`). A response already started is cut, so the client sees
 * it failed instead of waiting.
 */
async function answerError(
  options: StudioHandlerOptions,
  req: IncomingMessage,
  res: ServerResponse,
  error: unknown,
): Promise<void> {
  const outside =
    error instanceof OutsideProjectError ||
    (error instanceof Error && error.name === 'OutsideProjectError')
  const status = error instanceof HttpError ? error.status : outside ? 403 : 500
  if (status === 500) {
    try {
      options.onError?.(error, req)
    } catch {}
  }
  if (res.headersSent) return void res.destroy()
  // The client reads the answer once it is done sending: drop the rest of the body first.
  if (!req.complete) await readBytes(req, 0).catch(() => {})
  if (!req.complete) res.setHeader('connection', 'close')
  json(res, status, { error: shortMessage(error) })
}

function decodePath(part: string): string {
  try {
    return decodeURIComponent(part)
  } catch {
    throw new HttpError(400, 'bad path')
  }
}

const shortMessage = (error: unknown): string => {
  const text = error instanceof Error ? error.message : String(error)
  return (text.split('\n')[0] ?? '').slice(0, 200) || 'server error'
}

const fileView = (file: CanvasFile): StudioFile => ({
  key: file.key,
  slug: file.slug,
  name: file.fileName,
})

/**
 * The projects with artboards, and `shown` even while it is empty: each with its files and the
 * artboards of the file shown (`requested`, else the one shown last, else the default).
 */
async function state(
  options: StudioHandlerOptions,
  shown: string | null,
  requested: string | null,
) {
  const listed = await Promise.all(
    options.workspace.list().map(async (project) => {
      await project.sync()
      const ask = project.key === shown ? requested : null
      const file =
        (ask ? project.file(ask) : undefined) ??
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
        file: fileView(file),
        files,
        artboards: await file.state(),
        ...(Object.keys(findings).length ? { findings } : {}),
      }
    }),
  )
  return {
    hubPort: options.hubPort?.() ?? null,
    hubError: options.hubError?.() ?? null,
    projects: listed.filter(
      (project) => project.files.some((file) => file.count > 0) || project.key === shown,
    ),
  }
}

/** The canvas file of a key: a file's own, or a project's (its default file). */
async function fileFor(workspace: Workspace, key: string): Promise<CanvasFile | undefined> {
  const found = await workspace.fileByKey(key)
  if (found) return found.file
  const project = workspace.byKey(key)
  if (!project) return undefined
  await project.sync()
  return project.file(project.defaultSlug())
}

/**
 * A project's files: `POST files` makes one (`{ name, from? }`, a copy of `from`), `PATCH
 * files/<slug>` renames it, `DELETE files/<slug>` deletes it, `PUT open` remembers the one shown
 * (`{ file }`), and `GET components` lists the project's components.
 */
async function filesRoute(
  project: Project,
  route: string,
  fileSlug: string | undefined,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (route === 'components') {
    if (req.method !== 'GET' || fileSlug !== undefined) return json(res, 405, { error: 'method' })
    const file = project.file(COMPONENTS_FILE.slug)
    const store = file?.store()
    const components = store ? await readComponents(store) : []
    const styles: Record<string, string> = {}
    for (const { id } of store ? await store.list() : []) {
      const artboard = await store?.get(id)
      if (artboard) styles[id] = artboardStyles(artboard.html)
    }
    return json(res, 200, {
      file: file ? fileView(file) : null,
      limit: DEFAULT_MAX_INSERT_HTML,
      components,
      styles,
    })
  }
  if (route === 'open') {
    if (req.method !== 'PUT' || fileSlug !== undefined) return json(res, 405, { error: 'method' })
    const body = (await readJson(req, STUDIO_MESSAGE_LIMIT)) as { file?: unknown }
    if (!isFileSlug(body?.file)) return json(res, 400, { error: 'file is required' })
    if (!(await project.setOpen(body.file))) return json(res, 404, { error: 'not found' })
    return void res.writeHead(204).end()
  }
  if (fileSlug === undefined) {
    if (req.method !== 'POST') return json(res, 405, { error: 'method' })
    const body = (await readJson(req, STUDIO_MESSAGE_LIMIT)) as {
      name?: unknown
      from?: unknown
    }
    const from = typeof body?.from === 'string' ? body.from : undefined
    const source = from ? project.file(from) : undefined
    if (from && !source) return json(res, 404, { error: 'not found' })
    const wanted = typeof body?.name === 'string' && body.name.trim() ? body.name.trim() : undefined
    const name = wanted ?? (source ? `${source.fileName} copy` : 'Untitled')
    const taken = new Set(project.files().map((file) => file.fileName.toLowerCase()))
    if (wanted && !source && taken.has(wanted.toLowerCase()))
      return json(res, 409, { error: 'name taken' })
    let unique = name
    for (let count = 2; !wanted && taken.has(unique.toLowerCase()); count++)
      unique = `${name} ${count}`
    const file = await project.createFile(unique, source ? { from: source.slug } : {})
    return json(res, 201, fileView(file))
  }
  if (!isFileSlug(fileSlug)) return json(res, 404, { error: 'not found' })
  if (req.method === 'PATCH') {
    const body = (await readJson(req, STUDIO_MESSAGE_LIMIT)) as { name?: unknown }
    if (typeof body?.name !== 'string' || !body.name.trim())
      return json(res, 400, { error: 'name is required' })
    try {
      const renamed = await project.renameFile(fileSlug, body.name)
      return renamed ? json(res, 200, fileView(renamed)) : json(res, 404, { error: 'not found' })
    } catch (error) {
      return json(res, 409, { error: error instanceof Error ? error.message : String(error) })
    }
  }
  if (req.method === 'DELETE') {
    try {
      if (!(await project.deleteFile(fileSlug))) return json(res, 404, { error: 'not found' })
    } catch (error) {
      return json(res, 409, { error: error instanceof Error ? error.message : String(error) })
    }
    return void res.writeHead(204).end()
  }
  json(res, 405, { error: 'method' })
}

/**
 * A project's exports: `GET` lists the export folder (`{ exports, open }`, newest first), `POST
 * ?name=<file name>` saves the body there without replacing a file (`201`, the entry; `-2`,
 * `-3`… on a repeat), and `POST open` / `POST reveal` (`{ path }`, a file of that folder) open it
 * or show it in its folder when {@link StudioHandlerOptions.openExports} allows. An export folder
 * that is a link out of the project is refused (`403`) for all four.
 */
async function exportsRoute(
  options: StudioHandlerOptions,
  directory: string,
  action: string | undefined,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<void> {
  const leaves = async () => {
    if (await exportFolderLeavesProject(directory)) {
      throw new HttpError(403, 'the export folder leads out of the project')
    }
  }
  if (action === undefined && req.method === 'GET') {
    await leaves()
    return json(res, 200, {
      exports: await listExports(directory, EXPORTS_LISTED),
      open: Boolean(options.openExports),
    })
  }
  if (req.method !== 'POST') return drained(req, res, 405, { error: 'method' })
  if (action === undefined) {
    const name = exportFileName(url.searchParams.get('name'))
    if (!name) return drained(req, res, 400, { error: 'bad file name' })
    // A form of another site can only send these types (or none) without asking first.
    const type = mediaType(req)
    if (!type || FORM_TYPES.includes(type)) {
      throw new HttpError(415, 'content-type must be the type of the file')
    }
    const tooLarge = `larger than ${STUDIO_EXPORT_LIMIT / 1024 / 1024} MB`
    if (Number(req.headers['content-length'] ?? 0) > STUDIO_EXPORT_LIMIT) {
      throw new HttpError(413, tooLarge)
    }
    await leaves()
    const data = await readBytes(req, STUDIO_EXPORT_LIMIT)
    if (!data) return json(res, 413, { error: tooLarge })
    return json(res, 201, await saveExport(directory, name, data))
  }
  const opener = options.openExports
  if (!opener) return drained(req, res, 404, { error: 'opening exports is off' })
  const body = (await readJson(req, STUDIO_MESSAGE_LIMIT)) as { path?: unknown }
  await leaves()
  const file = await exportFileOf(directory, body.path)
  if (!file) return json(res, 404, { error: 'not an export of the project' })
  const how = action === 'reveal' ? 'reveal' : 'open'
  await (opener === true ? openOnThisMachine(file, how) : opener(file, how))
  res.writeHead(204).end()
}

/** How many exports `GET /api/exports/<project>` lists. */
const EXPORTS_LISTED = 30

/** The content types an HTML form sends: a browser sends them anywhere without asking first. */
const FORM_TYPES = ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']

/** The program that opens a file or shows it in its folder, and its arguments. */
export type OpenerCommand = {
  command: string
  args: string[]
  /** Passed as written (`windowsVerbatimArguments`): Windows only, explorer reads its own line. */
  verbatim?: boolean
}

/**
 * How {@link openOnThisMachine} opens `file` (an absolute path) or shows it in its folder: `open`
 * (`-R` to reveal) on macOS, `explorer.exe` on Windows, `xdg-open` elsewhere (on the folder, to
 * reveal). No shell runs, and a path never reads as an option.
 */
export function openerCommand(
  file: string,
  how: 'open' | 'reveal',
  platform: NodeJS.Platform = process.platform,
): OpenerCommand {
  if (platform === 'win32') {
    // explorer.exe parses its own command line, not as programs usually do: Node's quoting of
    // `/select,C:\a b\c.png` as one quoted argument opens Documents instead. It wants the switch
    // bare and the path in quotes (commas inside them too), written as is. Windows names never
    // hold `"`.
    if (!path.win32.isAbsolute(file) || file.includes('"')) {
      throw new Error(`Cannot open "${file}": not an absolute Windows path.`)
    }
    const quoted = `"${file}"`
    return {
      command: 'explorer.exe',
      args: [how === 'reveal' ? `/select,${quoted}` : quoted],
      verbatim: true,
    }
  }
  if (!path.posix.isAbsolute(file)) throw new Error(`Cannot open "${file}": not an absolute path.`)
  if (platform === 'darwin') {
    return { command: 'open', args: how === 'reveal' ? ['-R', '--', file] : ['--', file] }
  }
  // xdg-open takes exactly one argument and no `--`; an absolute path never starts with `-`.
  return { command: 'xdg-open', args: [how === 'reveal' ? path.posix.dirname(file) : file] }
}

/**
 * Opens a file in its default app, or shows it in its folder, with the system's opener (found on
 * `PATH`, {@link openerCommand}). Resolves once the opener started; rejects when there is none.
 */
export function openOnThisMachine(file: string, how: 'open' | 'reveal'): Promise<void> {
  const { command, args, verbatim } = openerCommand(file, how)
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      ...(verbatim ? { windowsVerbatimArguments: true } : {}),
    })
    child.once('error', (error: NodeJS.ErrnoException) => {
      reject(
        error.code === 'ENOENT' ? new Error(`No ${command} on this machine to open files.`) : error,
      )
    })
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/** "Keep this" (`{ id }`): the rest of the group goes to the trash; `restore` puts it back. */
async function keepRoute(file: CanvasFile, req: IncomingMessage, res: ServerResponse) {
  const body = (await readJson(req, STUDIO_MESSAGE_LIMIT)) as { id?: unknown }
  if (!isArtboardId(body?.id)) return json(res, 404, { error: 'not a proposal' })
  const result = await file.keep(body.id)
  if (!result.ok) {
    return result.error === 'not_a_proposal'
      ? json(res, 404, { error: 'not a proposal' })
      : json(res, 409, { error: 'no other proposal' })
  }
  json(res, 200, {
    kept: { id: result.kept.id, name: result.kept.name, group: result.kept.group },
    removed: result.removed.map((artboard) => ({ id: artboard.id, name: artboard.name })),
    trash: result.trash,
  })
}

async function restoreRoute(file: CanvasFile, req: IncomingMessage, res: ServerResponse) {
  const body = (await readJson(req, STUDIO_MESSAGE_LIMIT)) as { trash?: unknown }
  const restored = typeof body?.trash === 'string' ? await file.restore(body.trash) : undefined
  if (!restored) return json(res, 404, { error: 'nothing to restore' })
  json(res, 200, { restored })
}

async function artboardRoute(
  file: CanvasFile,
  id: string,
  req: IncomingMessage,
  res: ServerResponse,
) {
  await file.sync()
  if (req.method === 'GET') {
    const document = await file.read(id)
    if (!document) return json(res, 404, { error: 'not found' })
    // Plain text, so the artboard never runs as a page of the Studio's origin.
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-version': document.version,
    })
    return void res.end(document.html)
  }
  if (req.method === 'PUT') {
    const body = (await readJson(req, STUDIO_DOCUMENT_LIMIT)) as {
      html?: unknown
      baseVersion?: unknown
      seen?: unknown
    }
    if (typeof body?.html !== 'string' || typeof body.baseVersion !== 'string') {
      return json(res, 400, { error: 'html and baseVersion are required' })
    }
    const seen = Array.isArray(body.seen)
      ? body.seen.filter((version): version is string => typeof version === 'string').slice(-100)
      : []
    const result = await file.write(id, body.html, {
      baseVersion: body.baseVersion,
      accept: seen,
      editedBy: 'human',
    })
    if (result.ok) return json(res, 200, { version: result.version })
    if (!result.current) return json(res, 404, { error: 'not found' })
    return json(res, 409, { version: result.current.version, html: result.current.html })
  }
  if (req.method === 'PATCH') {
    const body = (await readJson(req, STUDIO_MESSAGE_LIMIT)) as { name?: unknown }
    if (typeof body?.name !== 'string' || !body.name.trim())
      return json(res, 400, { error: 'name is required' })
    const renamed = await file.rename(id, body.name.slice(0, 200))
    if (!renamed) return json(res, 404, { error: 'not found' })
    const listed = (await file.state()).find((artboard) => artboard.id === id)
    return json(res, 200, listed ?? renamed)
  }
  if (req.method === 'DELETE') {
    if (!(await file.remove(id))) return json(res, 404, { error: 'not found' })
    return void res.writeHead(204).end()
  }
  json(res, 405, { error: 'method' })
}

/** A new artboard: a blank one, the given HTML, or a copy of `from` placed right after it. */
async function createRoute(file: CanvasFile, req: IncomingMessage, res: ServerResponse) {
  const body = (await readJson(req, STUDIO_DOCUMENT_LIMIT)) as {
    name?: unknown
    html?: unknown
    from?: unknown
  }
  await file.sync(0)
  const from = isArtboardId(body?.from) ? file.get(body.from) : undefined
  if (body?.from !== undefined && !from) return json(res, 404, { error: 'not found' })
  const source = from ? await file.read(from.id) : undefined
  const name =
    typeof body?.name === 'string' && body.name.trim()
      ? body.name.trim().slice(0, 200)
      : from
        ? `${from.name} copy`
        : 'Untitled'
  const html = source?.html ?? (typeof body?.html === 'string' ? body.html : BLANK_ARTBOARD)
  const [created] = await file.create(
    [{ name, html, ...(from?.width ? { width: from.width } : {}) }],
    from?.group,
    Date.now(),
    { editedBy: 'human', ...(from ? { after: from.id } : {}) },
  )
  const listed = (await file.state()).find((artboard) => artboard.id === created?.id)
  json(res, 201, listed ?? created)
}

async function serveStatic(root: string, pathname: string, res: ServerResponse): Promise<void> {
  const relative = pathname === '/' ? 'index.html' : decodePath(pathname.slice(1))
  const file = path.resolve(root, relative)
  if (
    !file.startsWith(root + path.sep) ||
    relative.split('/').some((part) => part.startsWith('.'))
  ) {
    return json(res, 404, { error: 'not found' })
  }
  let body: Buffer
  try {
    body = await readFile(file)
  } catch {
    if (relative === 'index.html') {
      res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      return void res.end('The Studio app is not built.')
    }
    return json(res, 404, { error: 'not found' })
  }
  res.writeHead(200, {
    'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
    // Built assets have hashed names; the page itself must follow an update.
    'cache-control': relative === 'index.html' ? 'no-store' : 'public, max-age=31536000, immutable',
  })
  res.end(body)
}

function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}

async function readBody(req: IncomingMessage, limit: number): Promise<string> {
  const bytes = await readBytes(req, limit)
  if (!bytes) throw new HttpError(413, 'body too large')
  return Buffer.from(bytes).toString('utf8')
}

/** The request's media type, lower case, without its parameters (`charset`…). */
function mediaType(req: IncomingMessage): string {
  return (req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
}

/**
 * A body that must be a JSON object: `415` without `content-type: application/json` (which a page
 * of another site cannot send without asking first), `413` past `limit`, `400` when it is not
 * JSON or not an object.
 */
async function readJson(req: IncomingMessage, limit: number): Promise<Record<string, unknown>> {
  if (mediaType(req) !== 'application/json') {
    throw new HttpError(415, 'content-type must be application/json')
  }
  let body: unknown
  const text = await readBody(req, limit)
  try {
    body = JSON.parse(text)
  } catch {
    throw new HttpError(400, 'invalid JSON')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'the body must be a JSON object')
  }
  return body as Record<string, unknown>
}

/**
 * The body as bytes, or undefined past `limit`: the rest is read and dropped, so the client is
 * done sending and reads the answer, up to {@link DRAIN_LIMIT} (then the connection is cut).
 */
async function readBytes(req: IncomingMessage, limit: number): Promise<Uint8Array | undefined> {
  let size = 0
  const chunks: Buffer[] = []
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size <= limit) chunks.push(chunk)
    else if (size > DRAIN_LIMIT) break
  }
  return size > limit ? undefined : new Uint8Array(Buffer.concat(chunks))
}

/** How much of a refused body is read and dropped before the connection is cut. */
const DRAIN_LIMIT = 2 * STUDIO_EXPORT_LIMIT

/** Answers once the body is read and dropped, so the client is done sending and reads it. */
async function drained(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  body: unknown,
): Promise<void> {
  await readBytes(req, 0)
  json(res, status, body)
}

/**
 * Only the Studio page itself (or a page the host allows) may change anything: a page on another
 * site could otherwise reach this loopback port, overwrite artboards or start a program. Browsers
 * send `Origin` with every request that changes something, so one without it is refused too.
 */
function allowedOrigin(options: StudioHandlerOptions, req: IncomingMessage): boolean {
  const origin = req.headers.origin
  if (!origin) return false
  const own = options.origin?.()
  if (origin === (own ? originOf(own) : `http://${req.headers.host}`)) return true
  const extra =
    typeof options.allowedOrigins === 'function' ? options.allowedOrigins() : options.allowedOrigins
  return (extra ?? []).some((allowed) => originOf(allowed) === origin)
}

/** `scheme://host[:port]` of an address, or undefined when it is not one. */
function originOf(address: string): string | undefined {
  try {
    const { origin } = new URL(address)
    return origin === 'null' ? undefined : origin
  } catch {
    return undefined
  }
}
