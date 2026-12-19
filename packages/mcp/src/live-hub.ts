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
  LIVE_CLOSE_PROTOCOL,
  LIVE_PROTOCOL,
  LIVE_PROTOCOLS,
  type LiveCapture,
  type LiveClientMessage,
  type LiveComment,
  type LiveDocument,
  type LiveRect,
  type LiveServerActivity,
  type LiveServerError,
  type LiveServerMessage,
  qualifyId,
  reduceActivity,
  type StoredDocument,
} from 'canvas4agents/agent'
import { type WebSocket, WebSocketServer } from 'ws'

export type LiveHubOptions = {
  /** Default 4747. `0` picks a free port (tests). */
  port?: number
  /** Default `127.0.0.1`: only this machine can connect. */
  host?: string
  /**
   * Page origins allowed to connect. Default: any `localhost` / `127.0.0.1` / `[::1]` origin, so
   * a site on the internet cannot feed documents to the agent.
   */
  allowedOrigins?: readonly string[]
  /** How long to wait for the editor to answer a write or capture. Default 15 s. */
  timeoutMs?: number
  log?: (message: string) => void
  /**
   * Where the agent's activity comes from (tool events, turn status, drafts); the hub forwards
   * every message to the editors. Default: a new hub (`hub.activity`).
   */
  activity?: ActivityHub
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
 * one collection's documents with their own ids.
 */
export type LiveHub = DocumentStore &
  CollectionStore & {
    /** Some editor is connected. */
    readonly connected: boolean
    /** Number of editors connected. */
    readonly editors: number
    /** Collection the editor used last shows, if it has collections. */
    readonly shown: string | undefined
    readonly port: number
    /** What any connected editor can do. */
    readonly capabilities: { capture: boolean; comments: boolean }
    /** Publish here what the agent does: editors get it as `activity` messages. */
    readonly activity: ActivityHub
    capture(id: string, options?: { rect?: LiveRect; width?: number }): Promise<LiveCapture>
    /** Comments of every editor; `documentId` is qualified like the documents' ids. */
    comments(): LiveComment[]
    replyComment(commentId: string, body: string): Promise<boolean>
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
  /** By qualified id. */
  documents: Map<string, LiveDocument>
  comments: LiveComment[]
  capabilities: { capture: boolean; comments: boolean }
  shown: string | undefined
  /** When a person last used it (hello, focus, an edit): requests go to the latest first. */
  usedAt: number
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

function localOrigin(origin: string | undefined): boolean {
  if (!origin) return true // Not a browser (a script, a test): only this machine reaches 127.0.0.1.
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname)
  } catch {
    return false
  }
}

const byQualifiedId = (documents: readonly LiveDocument[]) =>
  new Map(documents.map((document) => [qualifyId(document.collection, document.id), document]))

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
    for (const editor of editors.values()) editor.socket.send(data)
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
  const holders = (ref: string) => ordered().filter((editor) => editor.documents.has(ref))

  const server = new WebSocketServer({
    host,
    port: options.port ?? DEFAULT_LIVE_PORT,
    verifyClient: ({ origin }: { origin: string; req: IncomingMessage }) =>
      allowed ? allowed.includes(origin) : localOrigin(origin),
  })

  await new Promise<void>((resolvePromise, rejectPromise) => {
    server.once('listening', () => resolvePromise())
    server.once('error', (error: NodeJS.ErrnoException) => {
      rejectPromise(
        error.code === 'EADDRINUSE'
          ? new Error(
              `Port ${options.port ?? DEFAULT_LIVE_PORT} is in use (another canvas4agents-mcp --live?). Pass --port.`,
            )
          : error,
      )
    })
  })

  const dropEditor = (socket: WebSocket) => {
    if (!editors.delete(socket)) return
    log(`Editor disconnected (${editors.size} left).`)
    for (const [id, request] of pending) {
      if (request.socket !== socket) continue
      clearTimeout(request.timer)
      request.reject(new Error('The editor disconnected.'))
      pending.delete(id)
    }
  }

  server.on('connection', (socket) => {
    socket.on('message', (raw) => {
      let message: LiveClientMessage
      try {
        message = JSON.parse(String(raw)) as LiveClientMessage
      } catch {
        return
      }
      const editor = editors.get(socket)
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
          documents: byQualifiedId(message.documents),
          comments: [],
          capabilities: message.capabilities,
          shown: message.shown,
          usedAt: 0,
        }
        touch(next)
        editors.set(socket, next)
        const send = (message: ActivityMessage) =>
          socket.send(
            JSON.stringify({ type: 'activity', activity: message } satisfies LiveServerActivity),
          )
        if (current.status.busy) send({ type: 'status', status: current.status })
        for (const draft of current.drafts) {
          if (draft.state === 'writing' || draft.state === 'creating')
            send({ type: 'draft', draft })
        }
        log(`Editor connected with ${next.documents.size} document(s) (${editors.size} editor(s)).`)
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
        editor.documents = byQualifiedId(message.documents)
        editor.shown = message.shown
        touch(editor)
      } else if (message.type === 'comments') {
        editor.comments = message.comments
      } else if (message.type === 'focus') {
        touch(editor)
      }
    })
    socket.on('close', () => dropEditor(socket))
  })

  const request = (editor: Editor, message: Outgoing) => {
    const requestId = nextRequest++
    return new Promise<Reply>((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId)
        reject(new Error('The editor did not answer in time.'))
      }, timeoutMs)
      pending.set(requestId, { socket: editor.socket, resolve: resolvePromise, reject, timer })
      editor.socket.send(JSON.stringify({ ...message, requestId }))
    })
  }

  /** As a store gives it: the qualified id, the document's own fields. */
  const stored = (ref: string, document: LiveDocument): StoredDocument => {
    const { collection: _collection, ...rest } = document
    return { ...rest, id: ref }
  }

  const list = () => {
    const seen = new Map<string, LiveDocument>()
    for (const editor of ordered()) {
      for (const [ref, document] of editor.documents) if (!seen.has(ref)) seen.set(ref, document)
    }
    return seen
  }

  const get = async (ref: string) => {
    const document = holders(ref)[0]?.documents.get(ref)
    return document ? stored(ref, document) : undefined
  }

  const put: DocumentStore['put'] = async (ref, html, { baseVersion }) => {
    if (!editors.size) throw new Error(notConnected)
    const [first, ...others] = holders(ref)
    const document = first?.documents.get(ref)
    if (!first || !document) return { ok: false }
    const target = {
      id: document.id,
      ...(document.collection ? { collection: document.collection } : {}),
    }
    const reply = await request(first, { type: 'write', ...target, html, baseVersion })
    if (reply.ok && reply.version) {
      first.documents.set(ref, { ...document, html, version: reply.version, editedBy: 'agent' })
      // The other tabs with the same document at the same version take the write too.
      for (const other of others) {
        const copy = other.documents.get(ref)
        if (copy?.version !== baseVersion) continue
        request(other, { type: 'write', ...target, html, baseVersion }).then(
          (answer) => {
            if (answer.ok && answer.version) {
              other.documents.set(ref, {
                ...copy,
                html,
                version: answer.version,
                editedBy: 'agent',
              })
            }
          },
          () => undefined,
        )
      }
      return { ok: true, version: reply.version }
    }
    if (reply.current) first.documents.set(ref, reply.current)
    else if (reply.error === 'not_found') first.documents.delete(ref)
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

  const collections = (): CollectionInfo[] => {
    const counts = new Map<string, number>()
    for (const document of list().values()) {
      if (document.collection) {
        counts.set(document.collection, (counts.get(document.collection) ?? 0) + 1)
      }
    }
    for (const editor of editors.values()) {
      if (editor.shown && !counts.has(editor.shown)) counts.set(editor.shown, 0)
    }
    return [...counts].map(([slug, count]) => ({ slug, name: slug, count }))
  }

  return {
    get connected() {
      return editors.size > 0
    },
    get editors() {
      return editors.size
    },
    get shown() {
      return ordered()[0]?.shown
    },
    get port() {
      const address = server.address()
      return typeof address === 'object' && address ? address.port : (options.port ?? 0)
    },
    activity,
    get capabilities() {
      const all = [...editors.values()]
      return {
        capture: all.some((editor) => editor.capabilities.capture),
        comments: all.some((editor) => editor.capabilities.comments),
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
      const editor = holders(ref).find((entry) => entry.capabilities.capture)
      const document = editor?.documents.get(ref)
      if (!editor || !document) {
        if (!editors.size) throw new Error(notConnected)
        throw new Error(`No document "${ref}" in an editor that can capture.`)
      }
      const reply = await request(editor, {
        type: 'capture',
        id: document.id,
        ...(document.collection ? { collection: document.collection } : {}),
        ...captureOptions,
      })
      if (!reply.ok || !reply.capture) throw new Error(reply.error ?? 'Capture failed.')
      return reply.capture
    },
    comments: () => {
      const seen = new Map<string, LiveComment>()
      for (const editor of ordered()) {
        for (const comment of editor.comments) {
          if (seen.has(comment.id)) continue
          seen.set(comment.id, {
            ...comment,
            documentId: qualifyId(comment.collection, comment.documentId),
          })
        }
      }
      return [...seen.values()]
    },
    replyComment: async (commentId, body) => {
      const editor = ordered().find((entry) =>
        entry.comments.some((comment) => comment.id === commentId),
      )
      if (!editor) {
        if (!editors.size) throw new Error(notConnected)
        return false
      }
      const reply = await request(editor, { type: 'replyComment', commentId, body })
      return reply.ok
    },
    close: async () => {
      unsubscribe()
      for (const client of server.clients) client.terminate()
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
    },
  }
}

export const notConnected =
  'No editor is connected. Open the canvas4agents editor with the live session on (in the React example: add ?live=1 to the URL) and try again.'
