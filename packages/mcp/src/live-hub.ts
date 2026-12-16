/// <reference types="node" />
import type { IncomingMessage } from 'node:http'
import {
  DEFAULT_LIVE_PORT,
  type DocumentStore,
  documentInfo,
  LIVE_PROTOCOL,
  type LiveCapture,
  type LiveClientMessage,
  type LiveComment,
  type LiveDocument,
  type LiveRect,
  type LiveServerMessage,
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
}

/**
 * The documents open in a browser editor, seen as a {@link DocumentStore}: reads come from what the
 * editor published, writes are sent to the editor, which applies them only when the document is
 * still at `baseVersion` (the editor is the source of truth).
 */
export type LiveHub = DocumentStore & {
  readonly connected: boolean
  readonly port: number
  readonly capabilities: { capture: boolean; comments: boolean }
  capture(id: string, options?: { rect?: LiveRect; width?: number }): Promise<LiveCapture>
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

type Pending = {
  resolve: (message: Extract<LiveClientMessage, { type: 'reply' }>) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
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

export async function startLiveHub(options: LiveHubOptions = {}): Promise<LiveHub> {
  const host = options.host ?? '127.0.0.1'
  const timeoutMs = options.timeoutMs ?? 15_000
  const log = options.log ?? (() => undefined)
  const allowed = options.allowedOrigins

  let editor: WebSocket | undefined
  let documents = new Map<string, LiveDocument>()
  let comments: LiveComment[] = []
  let capabilities = { capture: false, comments: false }
  let nextRequest = 1
  const pending = new Map<number, Pending>()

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
    if (editor !== socket) return
    editor = undefined
    documents = new Map()
    comments = []
    for (const [id, request] of pending) {
      clearTimeout(request.timer)
      request.reject(new Error('The editor disconnected.'))
      pending.delete(id)
    }
  }

  server.on('connection', (socket) => {
    if (editor) {
      log('A new editor connected; the previous one is replaced.')
      const previous = editor
      dropEditor(previous)
      previous.close(4000, 'replaced')
    }
    editor = socket
    socket.on('message', (raw) => {
      let message: LiveClientMessage
      try {
        message = JSON.parse(String(raw)) as LiveClientMessage
      } catch {
        return
      }
      if (message.type === 'hello') {
        if (message.protocol !== LIVE_PROTOCOL) {
          socket.close(4001, 'protocol')
          return
        }
        capabilities = message.capabilities
        documents = new Map(message.documents.map((document) => [document.id, document]))
        log(`Editor connected with ${documents.size} document(s).`)
      } else if (message.type === 'documents') {
        documents = new Map(message.documents.map((document) => [document.id, document]))
      } else if (message.type === 'comments') {
        comments = message.comments
      } else if (message.type === 'reply') {
        const request = pending.get(message.requestId)
        if (!request) return
        clearTimeout(request.timer)
        pending.delete(message.requestId)
        request.resolve(message)
      }
    })
    socket.on('close', () => {
      if (editor === socket) log('Editor disconnected.')
      dropEditor(socket)
    })
  })

  const request = (message: Outgoing) => {
    const socket = editor
    if (!socket) return Promise.reject(new Error(notConnected))
    const requestId = nextRequest++
    return new Promise<Extract<LiveClientMessage, { type: 'reply' }>>((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId)
        reject(new Error('The editor did not answer in time.'))
      }, timeoutMs)
      pending.set(requestId, { resolve: resolvePromise, reject, timer })
      socket.send(JSON.stringify({ ...message, requestId }))
    })
  }

  const stored = (document: LiveDocument): StoredDocument => ({ ...document })

  return {
    get connected() {
      return Boolean(editor)
    },
    get port() {
      const address = server.address()
      return typeof address === 'object' && address ? address.port : (options.port ?? 0)
    },
    get capabilities() {
      return capabilities
    },
    list: async () => [...documents.values()].map((document) => documentInfo(stored(document))),
    get: async (id) => {
      const document = documents.get(id)
      return document ? stored(document) : undefined
    },
    put: async (id, html, { baseVersion }) => {
      const reply = await request({ type: 'write', id, html, baseVersion })
      if (reply.ok && reply.version) {
        const previous = documents.get(id)
        documents.set(id, {
          id,
          ...(previous?.name ? { name: previous.name } : {}),
          html,
          version: reply.version,
          editedBy: 'agent',
        })
        return { ok: true, version: reply.version }
      }
      if (reply.current) documents.set(id, reply.current)
      else if (reply.error === 'not_found') documents.delete(id)
      else throw new Error(reply.error ?? 'The editor refused the write.')
      return { ok: false, ...(reply.current ? { current: stored(reply.current) } : {}) }
    },
    capture: async (id, captureOptions = {}) => {
      const reply = await request({ type: 'capture', id, ...captureOptions })
      if (!reply.ok || !reply.capture) throw new Error(reply.error ?? 'Capture failed.')
      return reply.capture
    },
    comments: () => comments,
    replyComment: async (commentId, body) => {
      const reply = await request({ type: 'replyComment', commentId, body })
      return reply.ok
    },
    close: async () => {
      for (const client of server.clients) client.terminate()
      await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()))
    },
  }
}

export const notConnected =
  'No editor is connected. Open the canvas4agents editor with the live session on (in the React example: add ?live=1 to the URL) and try again.'
