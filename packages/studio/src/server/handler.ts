/// <reference types="node" />
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  isArtboardId,
  isFileSlug,
  OutsideProjectError,
  serveActivity,
} from '@canvas4agents/workspace'
import type { ArrangeMove } from 'canvas4agents/agent'
import { exportFileName } from 'canvas4agents/export'
import {
  STUDIO_DOCUMENT_LIMIT,
  STUDIO_EXPORT_LIMIT,
  STUDIO_MESSAGE_LIMIT,
  type StudioPlace,
} from '../api.js'
import {
  assertExportFolder,
  createStudioBackend,
  fileFor,
  STUDIO_ERROR_STATUS,
  type StudioBackend,
  type StudioBackendOptions,
  StudioError,
} from './backend.js'
import { STILL_LIMIT } from './still-files.js'

/** The built Studio app this package ships (`dist/app`, next to `dist/server`). */
export const STUDIO_APP_ROOT = fileURLToPath(new URL('../app/', import.meta.url))

/**
 * The Studio as an MCP App View this package ships (`dist/mcp-app/studio.html`): one HTML file,
 * scripts and styles inline, that an MCP server serves as its `ui://` resource. It reaches the
 * server only through the app-only tool `canvas_studio` (`createStudioBackend().run`).
 */
export const STUDIO_MCP_APP_HTML = fileURLToPath(new URL('../mcp-app/studio.html', import.meta.url))

/**
 * The backend's options (the projects, the activity, findings, opening exports: their routes are
 * `GET .../activity`, `POST .../stop`, `POST /api/message` and `POST /api/exports/<project>/open`
 * and `/reveal`) and the HTTP layer's own.
 */
export type StudioHandlerOptions = StudioBackendOptions & {
  /**
   * Routes of the host, tried first: answer the request and return `true`, or `false` to let the
   * Studio handle it. Same host and origin checks as the Studio's routes.
   */
  routes?: (
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ) => boolean | Promise<boolean>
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
  /**
   * The projects (keys) a request may reach, or `undefined` for all: a host whose page belongs to
   * one folder (a panel of a session) keeps it there. `GET /api/state` then lists only these
   * (`?project=` of another answers `403`), and every route of a project or file key (files,
   * artboards, comments, components, keep, restore, activity and its stream, stop, exports) answers
   * `403` for a key out of them, as does `POST /api/message` for a message naming another
   * project. Unknown keys answer `403` too, so a page cannot probe for projects. This is the limit
   * to rely on: the page's `?scope=project` (`StudioAppProps.lockProject`) only asks the state for
   * less. The host's {@link routes} and the static app are not limited; nor is the live hub at
   * `hubPort`, a separate server with its own `allowedProjects` (`startLiveHub`).
   */
  allowedProjects?: (
    request: IncomingMessage,
    url: URL,
  ) => readonly string[] | undefined | Promise<readonly string[] | undefined>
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
 * A request listener serving the Studio app and its API (`StudioApi` over HTTP), a thin layer over
 * {@link createStudioBackend}. It never rejects and answers every request: a route that fails
 * answers `400` (a body that is not the JSON object expected), `403` (another origin, a path out
 * of the project), `404`, `409`, `413` (too large), `415` (a body of the wrong type) or `500`
 * with a short message, never a stack; a {@link StudioError} answers its code's status.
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
  const backend = createStudioBackend(options)
  return async (req, res) => {
    try {
      // Every route's promise is awaited here, so whatever fails is answered below.
      await route(options, backend, appRoot, req, res)
    } catch (error) {
      await answerError(options, req, res, error)
    }
  }
}

async function route(
  options: StudioHandlerOptions,
  backend: StudioBackend,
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
  const allowed = pathname.startsWith('/api/') ? await allowedOf(options, req, url) : undefined

  if (pathname === '/api/state' && req.method === 'GET') {
    const asked = url.searchParams.get('project') ?? url.searchParams.get('canvas')
    if (allowed && asked && !allowed.has(asked)) throw new HttpError(403, NOT_ALLOWED)
    const state = await backend.state({
      project: asked ?? (allowed ? ([...allowed][0] ?? null) : null),
      slug: url.searchParams.get('file'),
      only: url.searchParams.get('scope') === 'project',
    })
    if (!allowed) return json(res, 200, state)
    return json(res, 200, {
      ...state,
      projects: state.projects.filter((project) => allowed.has(project.key)),
    })
  }
  if (pathname === '/api/message' && req.method === 'POST') {
    const message = await readJson(req, STUDIO_MESSAGE_LIMIT)
    if (allowed && typeof message.project === 'string' && !allowed.has(message.project)) {
      throw new HttpError(403, NOT_ALLOWED)
    }
    await backend.message({ message })
    return void res.writeHead(204).end()
  }

  if (pathname === '/api/update/dismiss' && req.method === 'POST') {
    const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
    await backend.dismissUpdate({ version: body.version as string })
    return void res.writeHead(204).end()
  }

  const account = /^\/api\/review\/(sign-in|sign-out)$/.exec(pathname)
  if (account && req.method === 'POST') {
    await readJson(req, STUDIO_MESSAGE_LIMIT)
    if (account[1] === 'sign-in') return json(res, 200, await backend.signInToShare({}))
    await backend.signOutOfShare({})
    return void res.writeHead(204).end()
  }

  const exported = /^\/api\/exports\/([0-9a-f]{12})(?:\/(open|reveal|save-as))?$/.exec(pathname)
  if (exported) {
    if (allowed && !allowed.has(exported[1] ?? '')) throw new HttpError(403, NOT_ALLOWED)
    const project = workspace.byKey(exported[1] ?? '')
    if (!project) return drained(req, res, 404, { error: 'unknown project' })
    return exportsRoute(
      options,
      backend,
      project.key,
      project.directory,
      exported[2],
      req,
      res,
      url,
    )
  }

  const match = /^\/api\/canvases\/([0-9a-f]{12})\/([a-z]+)(?:\/([^/]+))?$/.exec(pathname)
  if (match) {
    const [, key = '', action = '', rest] = match
    const part = rest === undefined ? undefined : decodePath(rest)
    if (allowed && !(await keyAllowed(workspace, allowed, key))) {
      throw new HttpError(403, NOT_ALLOWED)
    }
    if (action === 'place') {
      if (!workspace.byKey(key)) return json(res, 404, { error: 'canvas' })
      if (req.method !== 'POST' || part !== undefined) return json(res, 405, { error: 'method' })
      const { to } = await readJson(req, STUDIO_MESSAGE_LIMIT)
      return json(
        res,
        200,
        await backend.moveCanvas({ project: key, to: to as StudioPlace['kind'] }),
      )
    }
    if (action === 'files' || action === 'open' || action === 'components') {
      if (!workspace.byKey(key)) return json(res, 404, { error: 'canvas' })
      return filesRoute(backend, key, action, part, req, res)
    }
    if (action === 'activity' || action === 'stop') {
      if (!workspace.byKey(key) || !options.activity) return json(res, 404, { error: 'canvas' })
      if (action === 'activity' && req.method === 'GET' && part === undefined) {
        return serveActivity(options.activity, key, req, res, {
          ...(options.drafts ? { drafts: options.drafts } : {}),
        })
      }
      if (action === 'stop' && req.method === 'POST' && part === undefined) {
        return json(res, 200, await backend.stop({ project: key }))
      }
      return json(res, 405, { error: 'method' })
    }
    if (!(await fileFor(workspace, key))) return json(res, 404, { error: 'canvas' })
    if (action === 'keep' && req.method === 'POST' && part === undefined) {
      const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
      return json(
        res,
        200,
        await backend.keepProposal({
          file: key,
          id: body.id as string,
          replaceCurrent: body.replaceCurrent === true,
        }),
      )
    }
    if (action === 'arrange' && req.method === 'POST' && part === undefined) {
      const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
      return json(
        res,
        200,
        await backend.arrange({
          file: key,
          moves: body.moves as ArrangeMove[],
          baseVersion: body.baseVersion as string,
        }),
      )
    }
    if (action === 'restore' && req.method === 'POST' && part === undefined) {
      const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
      return json(
        res,
        200,
        await backend.restoreProposals({ file: key, trash: body.trash as string }),
      )
    }
    if (action === 'share' && part === undefined) {
      if (req.method === 'PUT') {
        const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
        const artboards = body.artboards as string[]
        return json(res, 200, await backend.share({ file: key, artboards }))
      }
      if (req.method === 'DELETE') {
        await backend.stopSharing({ file: key })
        return void res.writeHead(204).end()
      }
      return json(res, 405, { error: 'method' })
    }
    if (action === 'comments' && part === undefined) {
      if (req.method === 'GET') return json(res, 200, await backend.comments({ file: key }))
      if (req.method === 'PUT') {
        const body = await readJson(req, STUDIO_DOCUMENT_LIMIT)
        await backend.saveComments({ file: key, comments: body.comments as unknown[] })
        return void res.writeHead(204).end()
      }
      return json(res, 405, { error: 'method' })
    }
    if (action === 'stills' && part !== undefined) {
      return stillRoute(backend, key, part, req, res, url)
    }
    if (action === 'artboards') {
      if (part === undefined) {
        if (req.method !== 'POST') return json(res, 405, { error: 'method' })
        const body = await readJson(req, STUDIO_DOCUMENT_LIMIT)
        return json(
          res,
          201,
          await backend.createArtboard({
            file: key,
            ...(body.name !== undefined ? { name: body.name as string } : {}),
            ...(body.html !== undefined ? { html: body.html as string } : {}),
            ...(body.from !== undefined ? { from: body.from as string } : {}),
          }),
        )
      }
      if (!isArtboardId(part)) return json(res, 404, { error: 'not found' })
      return artboardRoute(backend, key, part, req, res)
    }
    return json(res, 404, { error: 'not found' })
  }

  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(appRoot, pathname, res)
  json(res, 404, { error: 'not found' })
}

const NOT_ALLOWED = 'project not allowed'

/** The projects this request may reach ({@link StudioHandlerOptions.allowedProjects}). */
async function allowedOf(
  options: StudioHandlerOptions,
  req: IncomingMessage,
  url: URL,
): Promise<ReadonlySet<string> | undefined> {
  if (!options.allowedProjects) return undefined
  const keys = await options.allowedProjects(req, url)
  return keys ? new Set(keys) : undefined
}

/** Whether a project key, or a file key of a project, is one of `allowed`. */
async function keyAllowed(
  workspace: StudioHandlerOptions['workspace'],
  allowed: ReadonlySet<string>,
  key: string,
): Promise<boolean> {
  if (allowed.has(key)) return true
  const found = await workspace.fileByKey(key)
  return Boolean(found && allowed.has(found.project.key))
}

/** An answer only HTTP gives (a bad path, another origin, a body of the wrong type or size). */
class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

/**
 * Answers a request whose route failed: {@link HttpError}'s status, a {@link StudioError}'s code's
 * (with its message as is), `403` for a path out of the project, else `500` (told to `onError`).
 * A response already started is cut, so the client sees it failed instead of waiting.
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
  const status =
    error instanceof HttpError
      ? error.status
      : error instanceof StudioError
        ? STUDIO_ERROR_STATUS[error.code]
        : outside
          ? 403
          : 500
  if (status === 500) {
    try {
      options.onError?.(error, req)
    } catch {}
  }
  if (res.headersSent) return void res.destroy()
  // The client reads the answer once it is done sending: drop the rest of the body first.
  if (!req.complete) await readBytes(req, 0).catch(() => {})
  if (!req.complete) res.setHeader('connection', 'close')
  json(res, status, { error: error instanceof StudioError ? error.message : shortMessage(error) })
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

/**
 * A project's files: `POST files` makes one (`{ name, from? }`, a copy of `from`), `PATCH
 * files/<slug>` renames it, `DELETE files/<slug>` deletes it, `PUT open` remembers the one shown
 * (`{ file }`), and `GET components` lists the project's components.
 */
async function filesRoute(
  backend: StudioBackend,
  project: string,
  route: string,
  slug: string | undefined,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (route === 'components') {
    if (req.method !== 'GET' || slug !== undefined) return json(res, 405, { error: 'method' })
    return json(res, 200, await backend.components({ project }))
  }
  if (route === 'open') {
    if (req.method !== 'PUT' || slug !== undefined) return json(res, 405, { error: 'method' })
    const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
    await backend.openFile({ project, slug: body.file as string })
    return void res.writeHead(204).end()
  }
  if (slug === undefined) {
    if (req.method !== 'POST') return json(res, 405, { error: 'method' })
    const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
    return json(
      res,
      201,
      await backend.createFile({
        project,
        ...(body.name !== undefined ? { name: body.name as string } : {}),
        ...(body.from !== undefined ? { from: body.from as string } : {}),
      }),
    )
  }
  if (!isFileSlug(slug)) return json(res, 404, { error: 'not found' })
  if (req.method === 'PATCH') {
    const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
    return json(res, 200, await backend.renameFile({ project, slug, name: body.name as string }))
  }
  if (req.method === 'DELETE') {
    await backend.deleteFile({ project, slug })
    return void res.writeHead(204).end()
  }
  json(res, 405, { error: 'method' })
}

/**
 * A project's exports: `GET` lists the export folder and the files saved elsewhere with "Save
 * as…" (`{ exports, open }`, newest first), `POST ?name=<file name>` saves the body there without
 * replacing a file (`201`, the entry; `-2`, `-3`… on a repeat), `POST save-as?name=<file name>`
 * shows the system's save dialog and writes the body where the person chose (`200`, `{ status,
 * export?, reason?, open }`; no path comes from the page), and `POST open` / `POST reveal` (`{
 * path }`, a file of that folder or one saved with "Save as…") open it or show it in its folder
 * when {@link StudioHandlerOptions.openExports} allows. An export folder that is a link out of the
 * project is refused (`403`).
 */
async function exportsRoute(
  options: StudioHandlerOptions,
  backend: StudioBackend,
  project: string,
  directory: string,
  action: string | undefined,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<void> {
  if (action === undefined && req.method === 'GET') {
    return json(res, 200, await backend.exports({ project }))
  }
  if (req.method !== 'POST') return drained(req, res, 405, { error: 'method' })
  if (action === undefined || action === 'save-as') {
    const name = url.searchParams.get('name') ?? ''
    if (!exportFileName(name)) return drained(req, res, 400, { error: 'bad file name' })
    // A form of another site can only send these types (or none) without asking first.
    const type = mediaType(req)
    if (!type || FORM_TYPES.includes(type)) {
      throw new HttpError(415, 'content-type must be the type of the file')
    }
    const tooLarge = `larger than ${STUDIO_EXPORT_LIMIT / 1024 / 1024} MB`
    if (Number(req.headers['content-length'] ?? 0) > STUDIO_EXPORT_LIMIT) {
      throw new HttpError(413, tooLarge)
    }
    // Before reading the body, which may be large (a save as with a dialog checks its way).
    if (action === undefined || !options.saveDialog) await assertExportFolder(directory)
    const data = await readBytes(req, STUDIO_EXPORT_LIMIT)
    if (!data) return json(res, 413, { error: tooLarge })
    if (action === 'save-as') {
      return json(res, 200, await backend.saveExportAs({ project, name, data }))
    }
    return json(res, 201, await backend.saveExport({ project, name, data }))
  }
  if (!options.openExports) return drained(req, res, 404, { error: 'opening exports is off' })
  const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
  const args = { project, path: body.path as string }
  await (action === 'reveal' ? backend.revealExport(args) : backend.openExport(args))
  res.writeHead(204).end()
}

/** The content types an HTML form sends: a browser sends them anywhere without asking first. */
const FORM_TYPES = ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']

/**
 * An image of an artboard, by the key of what it shows: `GET` gives it with its heights in headers
 * (`404`: none), `PUT ?page=<px>&height=<px>` keeps the body (`&partial=1`: the page was still loading).
 */
async function stillRoute(
  backend: StudioBackend,
  file: string,
  key: string,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<void> {
  if (req.method === 'GET') {
    const still = await backend.readStill({ file, key })
    if (!still) return json(res, 404, { error: 'not found' })
    res.writeHead(200, {
      'content-type': still.type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'x-page-height': String(still.pageHeight),
      'x-height': String(still.height),
      ...(still.partial ? { 'x-partial': '1' } : {}),
    })
    return void res.end(still.data)
  }
  if (req.method !== 'PUT') return drained(req, res, 405, { error: 'method' })
  if (!mediaType(req).startsWith('image/')) {
    throw new HttpError(415, 'content-type must be the type of the image')
  }
  const data = await readBytes(req, STILL_LIMIT)
  if (!data) throw new HttpError(413, 'image too large')
  await backend.saveStill({
    file,
    key,
    data,
    pageHeight: Number(url.searchParams.get('page')),
    height: Number(url.searchParams.get('height')),
    partial: url.searchParams.get('partial') === '1',
  })
  res.writeHead(204).end()
}

async function artboardRoute(
  backend: StudioBackend,
  file: string,
  id: string,
  req: IncomingMessage,
  res: ServerResponse,
) {
  if (req.method === 'GET') {
    const document = await backend.readArtboard({ file, id })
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
    const body = await readJson(req, STUDIO_DOCUMENT_LIMIT)
    const result = await backend.saveArtboard({
      file,
      id,
      html: body.html as string,
      baseVersion: body.baseVersion as string,
      seen: body.seen as string[],
    })
    if (result.status === 'ok') return json(res, 200, { version: result.version })
    if (result.status === 'gone') return json(res, 404, { error: 'not found' })
    return json(res, 409, { version: result.version, html: result.html })
  }
  if (req.method === 'PATCH') {
    const body = await readJson(req, STUDIO_MESSAGE_LIMIT)
    if (body.name === undefined && body.synced === true) {
      return json(res, 200, await backend.syncScreen({ file, id }))
    }
    if (body.name === undefined && body.caption !== undefined) {
      const caption = body.caption as string
      return json(res, 200, await backend.captionArtboard({ file, id, caption }))
    }
    return json(res, 200, await backend.renameArtboard({ file, id, name: body.name as string }))
  }
  if (req.method === 'DELETE') {
    await backend.deleteArtboard({ file, id })
    return void res.writeHead(204).end()
  }
  json(res, 405, { error: 'method' })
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
