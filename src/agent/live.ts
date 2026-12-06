import type { EditedBy } from './store.js'

/**
 * Live session: an editor (a browser tab) connects to a local agent server over WebSocket,
 * publishes the documents it has open and applies the writes the server sends. The editor stays
 * the source of truth: every write is a compare-and-set against the editor's current version.
 *
 * Messages are JSON. Editor → server: `hello`, `documents`, `comments`, `reply`.
 * Server → editor: `write`, `capture`, `replyComment` (each with a `requestId` the `reply` echoes).
 */
export const LIVE_PROTOCOL = 'canvas4agents-live/1'

/** Default port of the local agent server. */
export const DEFAULT_LIVE_PORT = 4747

export type LiveDocument = {
  id: string
  name?: string
  html: string
  version: string
  editedBy: EditedBy
}

export type LiveComment = {
  id: string
  documentId: string
  /** Element path (`nodeId`) the comment is pinned to. */
  nodeId: string
  target: { tag: string; text: string }
  body: string
  authorName: string | null
  createdAt: string
  resolved: boolean
  replies: { author: 'user' | 'assistant'; authorName: string | null; body: string }[]
}

/** Part of the page in page px, from the top-left of the document. */
export type LiveRect = { x: number; y: number; width: number; height: number }

export type LiveCapture = {
  /** Base64 image data. */
  data: string
  mimeType: string
  width: number
  height: number
}

export type LiveWriteResult = { ok: true; version: string } | { ok: false; current?: LiveDocument }

export type LiveClientMessage =
  | {
      type: 'hello'
      protocol: typeof LIVE_PROTOCOL
      documents: LiveDocument[]
      capabilities: { capture: boolean; comments: boolean }
    }
  | { type: 'documents'; documents: LiveDocument[] }
  | { type: 'comments'; comments: LiveComment[] }
  | {
      type: 'reply'
      requestId: number
      ok: boolean
      version?: string
      current?: LiveDocument
      capture?: LiveCapture
      error?: string
    }

export type LiveServerMessage =
  | { type: 'write'; requestId: number; id: string; html: string; baseVersion: string }
  | { type: 'capture'; requestId: number; id: string; rect?: LiveRect; width?: number }
  | { type: 'replyComment'; requestId: number; commentId: string; body: string }

/** What an editor gives a live session. */
export type LiveSource = {
  /** Documents open now, with their versions. */
  documents: () => LiveDocument[]
  /** Compare-and-set write by the agent: only when the document is still at `baseVersion`. */
  write: (id: string, html: string, baseVersion: string) => Promise<LiveWriteResult>
  /** Image of a document, or of a part of it. */
  capture?: (id: string, options: { rect?: LiveRect; width?: number }) => Promise<LiveCapture>
  comments?: () => LiveComment[]
  replyComment?: (commentId: string, body: string) => Promise<boolean>
}

export type LiveStatus = 'connecting' | 'connected' | 'closed'

export type LiveSessionOptions = {
  /** `ws://localhost:4747` by default. */
  url?: string
  source: LiveSource
  /** Retry delay while the server is not up. Default 2000 ms; `0` = no retry. */
  reconnectMs?: number
  onStatus?: (status: LiveStatus) => void
  /** WebSocket constructor; defaults to the global one (browsers, Workers, Node 22+). */
  WebSocket?: new (
    url: string,
  ) => WebSocketLike
}

/** The part of the WebSocket API a session uses. */
export type WebSocketLike = {
  readyState: number
  send(data: string): void
  close(): void
  addEventListener(type: 'open' | 'close' | 'error', listener: () => void): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
}

export type LiveSession = {
  /** Sends the documents (and comments) again if they changed: call it after every edit. */
  publish: () => void
  readonly status: LiveStatus
  close: () => void
}

/**
 * Connects an editor to a local agent server (`canvas4agents-mcp --live`). Retries while the
 * server is down, so the editor can open first.
 *
 * ```ts
 * const session = connectLiveSession({ source: { documents, write } })
 * // after each edit: session.publish()
 * ```
 */
export function connectLiveSession(options: LiveSessionOptions): LiveSession {
  const url = options.url ?? `ws://localhost:${DEFAULT_LIVE_PORT}`
  const reconnectMs = options.reconnectMs ?? 2000
  const Socket =
    options.WebSocket ??
    (globalThis as unknown as { WebSocket?: new (url: string) => WebSocketLike }).WebSocket
  if (!Socket) throw new Error('No WebSocket available: pass `WebSocket` in the options.')
  const { source } = options

  let socket: WebSocketLike | undefined
  let status: LiveStatus = 'connecting'
  let closed = false
  let retry: ReturnType<typeof setTimeout> | undefined
  let lastDocuments = ''
  let lastComments = ''

  const setStatus = (next: LiveStatus) => {
    if (status === next) return
    status = next
    options.onStatus?.(next)
  }

  const send = (message: LiveClientMessage) => {
    if (socket && socket.readyState === 1) socket.send(JSON.stringify(message))
  }

  const publish = () => {
    if (status !== 'connected') return
    const documents = source.documents()
    const serialized = JSON.stringify(documents)
    if (serialized !== lastDocuments) {
      lastDocuments = serialized
      send({ type: 'documents', documents })
    }
    if (source.comments) {
      const comments = source.comments()
      const serializedComments = JSON.stringify(comments)
      if (serializedComments !== lastComments) {
        lastComments = serializedComments
        send({ type: 'comments', comments })
      }
    }
  }

  const handle = async (message: LiveServerMessage) => {
    const reply = (
      fields: Omit<Extract<LiveClientMessage, { type: 'reply' }>, 'type' | 'requestId'>,
    ) => send({ type: 'reply', requestId: message.requestId, ...fields })
    try {
      if (message.type === 'write') {
        const result = await source.write(message.id, message.html, message.baseVersion)
        reply(
          result.ok
            ? { ok: true, version: result.version }
            : result.current
              ? { ok: false, current: result.current, error: 'conflict' }
              : { ok: false, error: 'not_found' },
        )
        publish()
      } else if (message.type === 'capture') {
        if (!source.capture) return reply({ ok: false, error: 'Capture is not available.' })
        const capture = await source.capture(message.id, {
          ...(message.rect ? { rect: message.rect } : {}),
          ...(message.width ? { width: message.width } : {}),
        })
        reply({ ok: true, capture })
      } else if (message.type === 'replyComment') {
        if (!source.replyComment) return reply({ ok: false, error: 'Comments are not available.' })
        const ok = await source.replyComment(message.commentId, message.body)
        reply(ok ? { ok } : { ok, error: 'not_found' })
        publish()
      }
    } catch (error) {
      reply({ ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  const connect = () => {
    if (closed) return
    setStatus('connecting')
    const current = new Socket(url)
    socket = current
    current.addEventListener('open', () => {
      if (socket !== current) return
      lastDocuments = ''
      lastComments = ''
      const documents = source.documents()
      lastDocuments = JSON.stringify(documents)
      send({
        type: 'hello',
        protocol: LIVE_PROTOCOL,
        documents,
        capabilities: { capture: Boolean(source.capture), comments: Boolean(source.comments) },
      })
      setStatus('connected')
      publish()
    })
    current.addEventListener('message', (event) => {
      if (socket !== current || typeof event.data !== 'string') return
      let message: LiveServerMessage
      try {
        message = JSON.parse(event.data) as LiveServerMessage
      } catch {
        return
      }
      if (message && typeof message === 'object' && typeof message.requestId === 'number') {
        void handle(message)
      }
    })
    current.addEventListener('close', () => {
      if (socket !== current) return
      socket = undefined
      setStatus(closed ? 'closed' : 'connecting')
      if (!closed && reconnectMs > 0) retry = setTimeout(connect, reconnectMs)
      else setStatus('closed')
    })
    current.addEventListener('error', () => {
      // `close` follows and schedules the retry.
    })
  }

  connect()

  return {
    publish,
    get status() {
      return status
    },
    close: () => {
      closed = true
      if (retry) clearTimeout(retry)
      socket?.close()
      socket = undefined
      setStatus('closed')
    },
  }
}

/** Base64 of bytes, without Node's `Buffer` (portable). */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}
