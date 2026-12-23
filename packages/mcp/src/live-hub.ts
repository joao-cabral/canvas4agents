/// <reference types="node" />
import type { IncomingMessage } from 'node:http'
import {
  ActivityHub,
  type ActivityMessage,
  type ActivityState,
  type CollectionInfo,
  type CollectionStore,
  DEFAULT_LIVE_PORT,
  type DocumentStore,
  documentInfo,
  EMPTY_ACTIVITY,
  findCollection,
  LIVE_CLOSE_PROJECT,
  LIVE_CLOSE_PROTOCOL,
  LIVE_PROTOCOL,
  LIVE_PROTOCOLS,
  type LiveCapabilities,
  type LiveCapture,
  type LiveClientMessage,
  type LiveComment,
  type LiveCorner,
  type LiveCornersRequest,
  type LiveDocument,
  type LiveExport,
  type LiveExportOptions,
  type LiveRect,
  type LiveServerActivity,
  type LiveServerError,
  type LiveServerMessage,
  qualifyId,
  reduceActivity,
  type StoredDocument,
  sanitizeCorners,
} from 'canvas4agents/agent'
import { type WebSocket, WebSocketServer } from 'ws'

export type LiveHubOptions = {
  /** Default 4747. `0` picks a free port (tests). */
  port?: number
  /** Default `127.0.0.1`: only this machine can connect. */
  host?: string
  /**
   * Page origins allowed to connect (checked at the upgrade: another origin gets `403` and no
   * connection). Default: any `localhost` / `127.0.0.1` / `[::1]` origin, so a site on the
   * internet cannot feed documents to the agent. A client that sends no `Origin` (a program, not
   * a browser) is accepted by the default and refused when this list is given.
   */
  allowedOrigins?: readonly string[]
  /**
   * The projects (keys) a connection may reach, or `undefined` for all, read once at the
   * WebSocket upgrade from its HTTP request and URL (`ws://127.0.0.1:<port>/<token>/live`,
   * `?token=`: the hub accepts any path). A host whose panel belongs to one folder passes its
   * page a URL that names it (the Studio's `liveUrl`) and answers its keys here. The connection is
   * then bound to them: a `hello` or `documents` without a `project`, or naming another (a
   * document, a comment or the project shown), gets an `error` message (`code: 'project'`) and
   * the connection is closed with {@link LIVE_CLOSE_PROJECT} (the editor stops retrying). Unknown
   * keys are refused the same way, and an empty list closes the connection at once, so a page
   * cannot probe for projects. Such a connection gets only the agent's activity of its projects.
   * A throw refuses the upgrade (`403`).
   */
  allowedProjects?: (
    request: IncomingMessage,
    url: URL,
  ) => readonly string[] | undefined | Promise<readonly string[] | undefined>
  /** How long to wait for the editor to answer a write or capture. Default 15 s. */
  timeoutMs?: number
  log?: (message: string) => void
  /**
   * Where the agent's activity comes from (tool events, turn status, drafts); the hub forwards
   * every message to the editors. Default: a new hub (`hub.activity`).
   */
  activity?: ActivityHub
}

/** The live editors as the tools see them: all of them, or those of one project. */
export type LiveEditorsView = DocumentStore &
  CollectionStore & {
    /** Some editor is connected. */
    readonly connected: boolean
    /** Collection the editor used last shows, if it has collections. */
    readonly shown: string | undefined
    /** What any connected editor can do. */
    readonly capabilities: LiveCapabilities
    capture(
      id: string,
      options?: { rect?: LiveRect; width?: number; times?: number[] },
    ): Promise<LiveCapture>
    /** A document (or an element of it) as a PNG or SVG file, drawn by an editor that exports. */
    exportArtboard(id: string, options: LiveExportOptions): Promise<LiveExport>
    /** Corners of a page that do not follow the box around them, measured by an editor. */
    corners(request: LiveCornersRequest & { collection?: string }): Promise<LiveCorner[]>
    /** Comments of every editor; `documentId` is qualified like the documents' ids. */
    comments(): LiveComment[]
    replyComment(commentId: string, body: string): Promise<boolean>
  }

/**
 * The documents open in browser editors, seen as a {@link DocumentStore}: reads come from what the
 * editors published, writes are sent to the editor, which applies them only when the document is
 * still at `baseVersion` (the editor is the source of truth).
 *
 * Several editors (tabs) can connect at once. A request goes to the editor used last that has the
 * document (the last one focused or edited); a write also reaches the other editors that have the
 * document at the same version, so open tabs stay alike.
 *
 * A document in a collection has the qualified id `<collection>:<id>` here; `collection(ref)` gives
 * one collection's documents with their own ids. Editors that show projects (`LiveDocument.project`)
 * are told apart with `forProject(key)`: the same view, limited to that project.
 */
export type LiveHub = LiveEditorsView & {
  /** Number of editors connected. */
  readonly editors: number
  readonly port: number
  /** Publish here what the agent does: editors get it as `activity` messages. */
  readonly activity: ActivityHub
  /** The editors seen from one project: others' documents, comments and `shown` are left out. */
  forProject(project: string): LiveEditorsView
  close(): Promise<void>
}

/** A server message before it gets its `requestId`. */
type Outgoing = LiveServerMessage extends infer M
  ? M extends LiveServerMessage
    ? Omit<M, 'requestId'>
    : never
  : never

type Reply = Extract<LiveClientMessage, { type: 'reply' }>

type Pending = {
  socket: WebSocket
  resolve: (message: Reply) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

/** One connected editor (a tab), after its `hello`. */
type Editor = {
  socket: WebSocket
  documents: LiveDocument[]
  comments: LiveComment[]
  capabilities: LiveCapabilities
  shown: string | undefined
  /** Project of `shown`. */
  project: string | undefined
  /** When a person last used it (hello, focus, an edit): requests go to the latest first. */
  usedAt: number
  /** The projects the connection is bound to (`allowedProjects`), or `undefined` for all. */
  bound: ReadonlySet<string> | undefined
  /** Stops the activity of its projects (a bound connection). */
  unsubscribe?: () => void
}

/** How long an editor may take to draw one export. */
const EXPORT_TIMEOUT_MS = 90_000

/** How long an editor may take to measure a page's corners: the agent's write waits for it. */
const CORNERS_TIMEOUT_MS = 10_000

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function localOrigin(origin: string | undefined): boolean {
  if (!origin) return true // Not a browser (a script, a test): only this machine reaches 127.0.0.1.
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname)
  } catch {
    return false
  }
}

/** Documents and comments take the editor's project when they name none. */
const withProject = <T extends { project?: string }>(items: readonly T[], project?: string) =>
  project ? items.map((item) => (item.project ? item : { ...item, project })) : [...items]

/** Whether something of `project` belongs to the view of `scope` (no scope: every project). */
const inScope = (project: string | undefined, scope: string | undefined) =>
  scope === undefined || project === undefined || project === scope

const refOf = (document: LiveDocument) => qualifyId(document.collection, document.id)

/**
 * Whether what a bound connection reports stays in its projects: it names one of them as the
 * project shown, and every document and comment (with that one as default) is of them too.
 */
function staysIn(bound: ReadonlySet<string>, project: unknown, items: unknown = []): boolean {
  if (typeof project !== 'string' || !bound.has(project) || !Array.isArray(items)) return false
  return (items as { project?: unknown }[]).every(
    (item) => item.project === undefined || bound.has(String(item.project)),
  )
}

const PROJECT_REFUSED = 'This connection may not reach that project.'

export async function startLiveHub(options: LiveHubOptions = {}): Promise<LiveHub> {
  const host = options.host ?? '127.0.0.1'
  const timeoutMs = options.timeoutMs ?? 15_000
  const log = options.log ?? (() => undefined)
  const allowed = options.allowedOrigins

  const editors = new Map<WebSocket, Editor>()
  const activity = options.activity ?? new ActivityHub()
  // The turn status and current drafts, for an editor that connects in the middle of a turn.
  let current: ActivityState = EMPTY_ACTIVITY
  const forward = (message: ActivityMessage) => {
    current = reduceActivity(current, message)
    const data = JSON.stringify({
      type: 'activity',
      activity: message,
    } satisfies LiveServerActivity)
    // A bound connection gets its projects' activity from its own subscriptions.
    for (const editor of editors.values()) if (!editor.bound) editor.socket.send(data)
  }
  const unsubscribe = activity.subscribeAll(forward)
  let nextRequest = 1
  let clock = 0
  const pending = new Map<number, Pending>()

  /** Editors, the one used last first. */
  const ordered = () => [...editors.values()].sort((a, b) => b.usedAt - a.usedAt)
  const touch = (editor: Editor) => {
    editor.usedAt = ++clock
  }
  /** An editor's document by qualified id, in the scope. */
  const documentIn = (editor: Editor, ref: string, scope: string | undefined) =>
    editor.documents.find((document) => refOf(document) === ref && inScope(document.project, scope))
  const holders = (ref: string, scope: string | undefined) =>
    ordered().filter((editor) => documentIn(editor, ref, scope))
  /** Puts `next` in place of `previous` in the editor's documents (or drops it). */
  const replace = (editor: Editor, previous: LiveDocument, next?: LiveDocument) => {
    const index = editor.documents.indexOf(previous)
    if (index < 0) return
    if (next) editor.documents[index] = next
    else editor.documents.splice(index, 1)
  }

  // The projects each upgrade request may reach (`allowedProjects`), until its connection opens.
  const bindings = new WeakMap<IncomingMessage, ReadonlySet<string>>()
  const allowedProjects = options.allowedProjects
  const server = new WebSocketServer({
    host,
    port: options.port ?? DEFAULT_LIVE_PORT,
    verifyClient: (
      { origin, req }: { origin: string; req: IncomingMessage },
      done: (result: boolean, code?: number, message?: string) => void,
    ) => {
      if (!(allowed ? allowed.includes(origin) : localOrigin(origin))) {
        done(false, 403, 'Forbidden')
        return
      }
      if (!allowedProjects) {
        done(true)
        return
      }
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? host}`)
      Promise.resolve()
        .then(() => allowedProjects(req, url))
        .then(
          (keys) => {
            if (keys) bindings.set(req, new Set(keys))
            done(true)
          },
          (error: unknown) => {
            log(`allowedProjects failed: ${error instanceof Error ? error.message : String(error)}`)
            done(false, 403, 'Forbidden')
          },
        )
    },
  })

  await new Promise<void>((resolvePromise, rejectPromise) => {
    server.once('listening', () => resolvePromise())
    server.once('error', (error: NodeJS.ErrnoException) => {
      rejectPromise(
        error.code === 'EADDRINUSE'
          ? Object.assign(
              new Error(
                `Port ${options.port ?? DEFAULT_LIVE_PORT} is in use (another canvas4agents-mcp --live?). Pass --port.`,
              ),
              { code: 'EADDRINUSE' },
            )
          : error,
      )
    })
  })

  const dropEditor = (socket: WebSocket) => {
    const editor = editors.get(socket)
    if (!editor) return
    editors.delete(socket)
    editor.unsubscribe?.()
    log(`Editor disconnected (${editors.size} left).`)
    for (const [id, request] of pending) {
      if (request.socket !== socket) continue
      clearTimeout(request.timer)
      request.reject(new Error('The editor disconnected.'))
      pending.delete(id)
    }
  }

  /** Refuses a bound connection that named another project (or none), and closes it. */
  const refuseProject = (socket: WebSocket) => {
    dropEditor(socket)
    const refusal: LiveServerError = { type: 'error', code: 'project', message: PROJECT_REFUSED }
    socket.send(JSON.stringify(refusal))
    socket.close(LIVE_CLOSE_PROJECT, 'project')
  }

  server.on('connection', (socket, upgrade: IncomingMessage) => {
    const bound = bindings.get(upgrade)
    bindings.delete(upgrade)
    // No project at all: nothing this connection could do (an unknown token, say).
    if (bound && !bound.size) {
      refuseProject(socket)
      return
    }
    socket.on('message', (raw) => {
      let message: LiveClientMessage
      try {
        message = JSON.parse(String(raw)) as LiveClientMessage
      } catch {
        return
      }
      if (!message || typeof message !== 'object') return
      const editor = editors.get(socket)
      if (
        bound &&
        ((message.type === 'hello' &&
          LIVE_PROTOCOLS.includes(message.protocol) &&
          !staysIn(bound, message.project, message.documents)) ||
          (editor &&
            message.type === 'documents' &&
            !staysIn(bound, message.project, message.documents)) ||
          (editor &&
            message.type === 'comments' &&
            !staysIn(bound, editor.project, message.comments)))
      ) {
        refuseProject(socket)
        return
      }
      if (message.type === 'hello') {
        if (!LIVE_PROTOCOLS.includes(message.protocol)) {
          const refusal: LiveServerError = {
            type: 'error',
            code: 'protocol',
            message: `This agent server speaks ${LIVE_PROTOCOL}; the editor sent ${String(message.protocol)}. Update canvas4agents and @canvas4agents/mcp to the same version.`,
          }
          socket.send(JSON.stringify(refusal))
          socket.close(LIVE_CLOSE_PROTOCOL, 'protocol')
          return
        }
        const next: Editor = {
          socket,
          documents: withProject(message.documents, message.project),
          comments: [],
          capabilities: message.capabilities,
          shown: message.shown,
          project: message.project,
          usedAt: 0,
          bound,
        }
        editor?.unsubscribe?.()
        touch(next)
        editors.set(socket, next)
        const send = (message: ActivityMessage) =>
          socket.send(
            JSON.stringify({ type: 'activity', activity: message } satisfies LiveServerActivity),
          )
        if (bound) {
          const stops = [...bound].map((project) => activity.subscribe(project, send))
          next.unsubscribe = () => {
            for (const stop of stops) stop()
          }
          const status = [...bound]
            .map((project) => activity.status(project))
            .find((entry) => entry.busy)
          if (status) send({ type: 'status', status })
        } else if (current.status.busy) send({ type: 'status', status: current.status })
        for (const draft of current.drafts) {
          if (bound && !bound.has(draft.project)) continue
          if (draft.state === 'writing' || draft.state === 'creating')
            send({ type: 'draft', draft })
        }
        log(
          `Editor connected with ${next.documents.length} document(s) (${editors.size} editor(s)).`,
        )
        return
      }
      if (message.type === 'reply') {
        const request = pending.get(message.requestId)
        if (!request || request.socket !== socket) return
        clearTimeout(request.timer)
        pending.delete(message.requestId)
        request.resolve(message)
        return
      }
      if (!editor) return
      if (message.type === 'documents') {
        editor.documents = withProject(message.documents, message.project)
        editor.shown = message.shown
        editor.project = message.project
        touch(editor)
      } else if (message.type === 'comments') {
        editor.comments = withProject(message.comments, editor.project)
      } else if (message.type === 'focus') {
        touch(editor)
      }
    })
    socket.on('close', () => dropEditor(socket))
  })

  const request = (editor: Editor, message: Outgoing, wait = timeoutMs) => {
    const requestId = nextRequest++
    return new Promise<Reply>((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId)
        reject(new Error('The editor did not answer in time.'))
      }, wait)
      pending.set(requestId, { socket: editor.socket, resolve: resolvePromise, reject, timer })
      editor.socket.send(JSON.stringify({ ...message, requestId }))
    })
  }

  /** As a store gives it: the qualified id, the document's own fields. */
  const stored = (ref: string, document: LiveDocument): StoredDocument => {
    const { collection: _collection, project: _project, ...rest } = document
    return { ...rest, id: ref }
  }

  /** Where a request about a document goes: its id, collection and project. */
  const targetOf = (document: LiveDocument) => ({
    id: document.id,
    ...(document.collection ? { collection: document.collection } : {}),
    ...(document.project ? { project: document.project } : {}),
  })

  const view = (scope: string | undefined): LiveEditorsView => {
    const list = () => {
      const seen = new Map<string, LiveDocument>()
      for (const editor of ordered()) {
        for (const document of editor.documents) {
          const ref = refOf(document)
          if (!seen.has(ref) && inScope(document.project, scope)) seen.set(ref, document)
        }
      }
      return seen
    }

    const get = async (ref: string) => {
      const editor = holders(ref, scope)[0]
      const document = editor && documentIn(editor, ref, scope)
      return document ? stored(ref, document) : undefined
    }

    const put: DocumentStore['put'] = async (ref, html, { baseVersion }) => {
      if (!editors.size) throw new Error(notConnected)
      const [first, ...others] = holders(ref, scope)
      const document = first && documentIn(first, ref, scope)
      if (!first || !document) return { ok: false }
      const target = targetOf(document)
      const reply = await request(first, { type: 'write', ...target, html, baseVersion })
      if (reply.ok && reply.version) {
        replace(first, document, { ...document, html, version: reply.version, editedBy: 'agent' })
        // The other tabs with the same document at the same version take the write too.
        for (const other of others) {
          const copy = documentIn(other, ref, document.project ?? scope)
          if (copy?.version !== baseVersion) continue
          request(other, { type: 'write', ...targetOf(copy), html, baseVersion }).then(
            (answer) => {
              if (answer.ok && answer.version) {
                replace(other, copy, { ...copy, html, version: answer.version, editedBy: 'agent' })
              }
            },
            () => undefined,
          )
        }
        return { ok: true, version: reply.version }
      }
      if (reply.current) {
        replace(first, document, {
          ...reply.current,
          ...(document.project && !reply.current.project ? { project: document.project } : {}),
        })
      } else if (reply.error === 'not_found') replace(first, document)
      else throw new Error(reply.error ?? 'The editor refused the write.')
      return { ok: false, ...(reply.current ? { current: stored(ref, reply.current) } : {}) }
    }

    /** One collection's documents, with their own ids. */
    const scoped = (slug: string): DocumentStore => ({
      list: async () =>
        [...list()]
          .filter(([, document]) => document.collection === slug)
          .map(([ref, document]) => ({ ...documentInfo(stored(ref, document)), id: document.id })),
      get: async (id) => {
        const document = await get(qualifyId(slug, id))
        return document ? { ...document, id } : undefined
      },
      put: async (id, html, putOptions) => {
        const result = await put(qualifyId(slug, id), html, putOptions)
        return !result.ok && result.current
          ? { ok: false, current: { ...result.current, id } }
          : result
      },
    })

    /** Editors of the scope, the one used last first. */
    const showing = () => ordered().filter((editor) => inScope(editor.project, scope))

    const collections = (): CollectionInfo[] => {
      const counts = new Map<string, number>()
      for (const document of list().values()) {
        if (document.collection) {
          counts.set(document.collection, (counts.get(document.collection) ?? 0) + 1)
        }
      }
      for (const editor of showing()) {
        if (editor.shown && !counts.has(editor.shown)) counts.set(editor.shown, 0)
      }
      return [...counts].map(([slug, count]) => ({ slug, name: slug, count }))
    }

    const comments = () => {
      const seen = new Map<string, LiveComment>()
      for (const editor of ordered()) {
        for (const comment of editor.comments) {
          if (seen.has(comment.id) || !inScope(comment.project, scope)) continue
          seen.set(comment.id, {
            ...comment,
            documentId: qualifyId(comment.collection, comment.documentId),
          })
        }
      }
      return [...seen.values()]
    }

    return {
      get connected() {
        return editors.size > 0
      },
      get shown() {
        return showing()[0]?.shown
      },
      get capabilities() {
        const all = showing()
        return {
          capture: all.some((editor) => editor.capabilities.capture),
          comments: all.some((editor) => editor.capabilities.comments),
          export: all.some((editor) => editor.capabilities.export === true),
          corners: all.some((editor) => editor.capabilities.corners === true),
        }
      },
      list: async () => [...list()].map(([ref, document]) => documentInfo(stored(ref, document))),
      get,
      put,
      collections: async () => collections(),
      collection: async (ref) => {
        const found = findCollection(collections(), ref)
        return found ? scoped(found.slug) : undefined
      },
      capture: async (ref, captureOptions = {}) => {
        const editor = holders(ref, scope).find((entry) => entry.capabilities.capture)
        const document = editor && documentIn(editor, ref, scope)
        if (!editor || !document) {
          if (!editors.size) throw new Error(notConnected)
          throw new Error(`No document "${ref}" in an editor that can capture.`)
        }
        // Several frames load the page and draw it once each: as long as an export.
        const reply = await request(
          editor,
          { type: 'capture', ...targetOf(document), ...captureOptions },
          captureOptions.times ? Math.max(timeoutMs, EXPORT_TIMEOUT_MS) : timeoutMs,
        )
        if (!reply.ok || !reply.capture) throw new Error(reply.error ?? 'Capture failed.')
        return reply.capture
      },
      exportArtboard: async (ref, exportOptions) => {
        const editor = holders(ref, scope).find((entry) => entry.capabilities.export === true)
        const document = editor && documentIn(editor, ref, scope)
        if (!editor || !document) {
          if (!editors.size) throw new Error(notConnected)
          throw new Error(`No document "${ref}" in an editor that can export.`)
        }
        // An export loads the page, waits for its images and fonts and draws it: longer than a write.
        const reply = await request(
          editor,
          { type: 'export', ...targetOf(document), ...exportOptions },
          Math.max(timeoutMs, EXPORT_TIMEOUT_MS),
        )
        if (!reply.ok || !reply.exported) throw new Error(reply.error ?? 'Export failed.')
        return reply.exported
      },
      corners: async (cornersRequest) => {
        const editor = showing().find((entry) => entry.capabilities.corners === true)
        if (!editor) throw new Error(notConnected)
        const project = scope ?? editor.project
        const reply = await request(
          editor,
          { type: 'corners', ...cornersRequest, ...(project ? { project } : {}) },
          Math.min(timeoutMs, CORNERS_TIMEOUT_MS),
        )
        if (!reply.ok) throw new Error(reply.error ?? 'The corners could not be measured.')
        return sanitizeCorners(reply.corners)
      },
      comments,
      replyComment: async (commentId, body) => {
        const editor = ordered().find((entry) =>
          entry.comments.some(
            (comment) => comment.id === commentId && inScope(comment.project, scope),
          ),
        )
        if (!editor) {
          if (!editors.size) throw new Error(notConnected)
          return false
        }
        const reply = await request(editor, { type: 'replyComment', commentId, body })
        return reply.ok
      },
    }
  }

  const hub = view(undefined) as LiveHub
  Object.defineProperties(hub, {
    editors: { get: () => editors.size, enumerable: true },
    port: {
      get: () => {
        const address = server.address()
        return typeof address === 'object' && address ? address.port : (options.port ?? 0)
      },
      enumerable: true,
    },
  })
  return Object.assign(hub, {
    activity,
    forProject: (project: string) => view(project),
    close: async () => {
      unsubscribe()
      for (const client of server.clients) client.terminate()
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
    },
  })
}

export const notConnected =
  'No editor is connected. Open the canvas4agents editor with the live session on (in the React example: add ?live=1 to the URL) and try again.'
