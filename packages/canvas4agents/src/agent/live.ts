import type { ArtboardCorner } from '../protocol.js'
import type { ActivityMessage } from './activity.js'
import type { EditedBy } from './store.js'

/**
 * Live session: editors (browser tabs) connect to a local agent server over WebSocket, publish
 * the documents they have open and apply the writes the server sends. The editor stays the source
 * of truth: every write is a compare-and-set against the editor's current version. Several
 * editors may connect at once; the server sends a request to the one used last that has the
 * document.
 *
 * Messages are JSON. Editor → server: `hello`, `documents`, `comments`, `focus`, `reply`.
 * Server → editor: `write`, `capture`, `export`, `corners`, `replyComment` (each with a `requestId` the
 * `reply` echoes), `activity` (what the agent is doing, for the editor to show; editors that do not show
 * it ignore it) and `error` (then the server closes the connection).
 *
 * Version 2 adds collections: a document may belong to one (`collection`, such as a canvas file),
 * and an editor says which one it shows (`shown`). A server on version 2 accepts version 1
 * editors (their documents have no collection).
 *
 * An editor with several projects (folders of canvas files, whose collections may share a slug)
 * also says which project each document and comment belongs to (`project`, a key) and which one
 * it shows (`project` next to `shown`); the server sends it back in `write` and `capture`. The
 * field is optional: without it a collection is matched by its slug alone, as before.
 *
 * `export` (an artboard or one of its elements as a PNG or SVG file) is optional too: an editor
 * that renders exports says so in `hello` (`capabilities.export`); servers send it only then.
 * `corners` (a page's corners, for the design check) works the same way (`capabilities.corners`).
 */
export const LIVE_PROTOCOL = 'canvas4agents-live/2'

/** Protocol versions a version 2 server accepts. */
export const LIVE_PROTOCOLS: readonly string[] = ['canvas4agents-live/1', LIVE_PROTOCOL]

/** Close code of a server that does not speak the editor's protocol: the editor stops retrying. */
export const LIVE_CLOSE_PROTOCOL = 4001

/**
 * Close code of a server that limits this connection to some projects (a host's panel) when the
 * editor names another project, or none: the editor stops retrying.
 */
export const LIVE_CLOSE_PROJECT = 4003

/** Default port of the local agent server. */
export const DEFAULT_LIVE_PORT = 4747

export type LiveDocument = {
  id: string
  /** Slug of the collection it belongs to (`[a-z0-9-]`), if the editor has collections. */
  collection?: string
  /** Key of the project the collection belongs to, if the editor has several. */
  project?: string
  name?: string
  html: string
  version: string
  editedBy: EditedBy
}

export type LiveComment = {
  id: string
  documentId: string
  /** Collection of the document. */
  collection?: string
  /** Project of the collection. */
  project?: string
  /** Element path (`nodeId`) the comment is pinned to. */
  nodeId: string
  target: { tag: string; text: string }
  body: string
  authorName: string | null
  createdAt: string
  resolved: boolean
  replies: { author: 'user' | 'assistant'; authorName: string | null; body: string }[]
  /** Someone with a review link wrote it, not the user: an opinion, not a request. */
  fromReviewLink?: boolean
}

/** Part of the page in page px, from the top-left of the document. */
export type LiveRect = { x: number; y: number; width: number; height: number }

export type LiveCapture = {
  /** Base64 image data. */
  data: string
  mimeType: string
  width: number
  height: number
  /** The page's height in px when the image shows only its top `shownHeight` px (too tall). */
  pageHeight?: number
  /** Page px from the top the image covers, when it is cropped (`pageHeight` is set). */
  shownHeight?: number
  /** A capture with `times`: the frames in the image, and the animations the page has. */
  motion?: LiveCaptureMotion
}

export type LiveCaptureMotion = {
  /** Time of each frame in ms, in reading order. */
  times: number[]
  /** Animations found (CSS and Web Animations API). */
  count: number
  /** When the last one ends, in ms; an endless one counts one iteration. */
  duration: number
  infinite: boolean
}

const LIVE_EXPORT_FORMATS = ['png', 'svg', 'gif', 'webp', 'mp4', 'animated-svg'] as const
export type LiveExportFormat = (typeof LIVE_EXPORT_FORMATS)[number]

/** What an editor renders for `export`: an image (PNG at a scale, SVG) or an animation. */
export type LiveExportOptions = {
  format: LiveExportFormat
  /** PNG pixels per CSS px. Default 2. */
  scale?: number
  /** An element (path from `<body>`, as canvas_describe numbers them): the file is cropped to it. */
  nodeId?: string
  /** PNG: no page background (with `nodeId`, the element alone). */
  transparent?: boolean
}

export type LiveExport = {
  /** Base64 file data. */
  data: string
  mimeType: string
  /** Pixels (PNG) or CSS px (SVG). */
  width: number
  height: number
  /** CSS px of what it shows (the page or the element). */
  pageWidth: number
  pageHeight: number
  /** Images or fonts that could not be inlined (they are missing from the file). */
  missing?: string[]
  /** Length of an animation, in ms. */
  duration?: number
}

export type LiveWriteResult = { ok: true; version: string } | { ok: false; current?: LiveDocument }

export type LiveClientMessage =
  | {
      type: 'hello'
      protocol: string
      documents: LiveDocument[]
      capabilities: LiveCapabilities
      /** Collection the editor shows now. */
      shown?: string
      /** Project of `shown` (and default project of the documents). */
      project?: string
    }
  | { type: 'documents'; documents: LiveDocument[]; shown?: string; project?: string }
  | { type: 'comments'; comments: LiveComment[] }
  /** A person is using this editor now: it becomes the one requests go to first. */
  | { type: 'focus' }
  | {
      type: 'reply'
      requestId: number
      ok: boolean
      version?: string
      current?: LiveDocument
      capture?: LiveCapture
      exported?: LiveExport
      corners?: LiveCorner[]
      error?: string
    }

/** A box whose corners do not follow the rounded box around it, as an editor measured it. */
export type LiveCorner = ArtboardCorner

/** A page to measure corners on: its HTML, and its width when no artboard shown has it. */
export type LiveCornersRequest = { html: string; id?: string; width?: number }

/** What an editor can do besides writes; the optional ones are left out by older editors. */
export type LiveCapabilities = {
  capture: boolean
  comments: boolean
  export?: boolean
  corners?: boolean
}

export type LiveServerMessage =
  | {
      type: 'write'
      requestId: number
      id: string
      collection?: string
      project?: string
      html: string
      baseVersion: string
    }
  | {
      type: 'capture'
      requestId: number
      id: string
      collection?: string
      project?: string
      rect?: LiveRect
      width?: number
      times?: number[]
    }
  | ({
      type: 'export'
      requestId: number
      id: string
      collection?: string
      project?: string
    } & LiveExportOptions)
  | ({
      type: 'corners'
      requestId: number
      collection?: string
      project?: string
    } & LiveCornersRequest)
  | { type: 'replyComment'; requestId: number; commentId: string; body: string }

/** What the agent is doing (an event, the turn status, a draft), for the editor to show. */
export type LiveServerActivity = { type: 'activity'; activity: ActivityMessage }

/**
 * The server refuses the editor (`protocol`: an unknown protocol; `project`: a project this
 * connection may not reach); the connection closes after it.
 */
export type LiveServerError = {
  type: 'error'
  code: 'protocol' | 'project' | string
  message: string
}

/** What an editor gives a live session. */
export type LiveSource = {
  /** Documents open now, with their versions. */
  documents: () => LiveDocument[]
  /** Collection the editor shows now, if it has collections. */
  shown?: () => string | undefined
  /** Project (key) the editor shows now, if it has several. */
  project?: () => string | undefined
  /**
   * Compare-and-set write by the agent: only when the document is still at `baseVersion`.
   * `collection` and `project` are the document's, when it has them.
   */
  write: (
    id: string,
    html: string,
    baseVersion: string,
    options?: { collection?: string; project?: string },
  ) => Promise<LiveWriteResult>
  /** Image of a document, or of a part of it. */
  capture?: (
    id: string,
    options: {
      rect?: LiveRect
      width?: number
      times?: number[]
      collection?: string
      project?: string
    },
  ) => Promise<LiveCapture>
  /** A document (or one of its elements) as a PNG or SVG file. */
  export?: (
    id: string,
    options: LiveExportOptions & { collection?: string; project?: string },
  ) => Promise<LiveExport>
  /** Measures a page's corners in a frame of its own (the design check). */
  corners?: (
    request: LiveCornersRequest & { collection?: string; project?: string },
  ) => Promise<LiveCorner[]>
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
  /** The server refused the editor (another protocol version): the session stops retrying. */
  onError?: (message: string) => void
  /** What the agent is doing, as the server streams it (`reduceActivity` keeps a state of it). */
  onActivity?: (message: ActivityMessage) => void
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
  addEventListener(type: 'open' | 'error', listener: () => void): void
  addEventListener(
    type: 'close',
    listener: (event: { code?: number; reason?: string }) => void,
  ): void
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void
}

export type LiveSession = {
  /** Sends the documents (and comments) again if they changed: call it after every edit. */
  publish: () => void
  /** A person is using this editor now (call it on focus): the agent's requests come here first. */
  focus: () => void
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
  let refusal: string | undefined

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
    const shown = source.shown?.()
    const project = source.project?.()
    const serialized = JSON.stringify([documents, shown, project])
    if (serialized !== lastDocuments) {
      lastDocuments = serialized
      send({
        type: 'documents',
        documents,
        ...(shown ? { shown } : {}),
        ...(project ? { project } : {}),
      })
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

  const target = (message: { collection?: string; project?: string }) => ({
    ...(message.collection ? { collection: message.collection } : {}),
    ...(message.project ? { project: message.project } : {}),
  })

  const handle = async (message: LiveServerMessage) => {
    const reply = (
      fields: Omit<Extract<LiveClientMessage, { type: 'reply' }>, 'type' | 'requestId'>,
    ) => send({ type: 'reply', requestId: message.requestId, ...fields })
    try {
      if (message.type === 'write') {
        const result = await source.write(
          message.id,
          message.html,
          message.baseVersion,
          target(message),
        )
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
          ...(message.times?.length ? { times: message.times } : {}),
          ...target(message),
        })
        reply({ ok: true, capture })
      } else if (message.type === 'export') {
        if (!source.export) return reply({ ok: false, error: 'Export is not available.' })
        const exported = await source.export(message.id, {
          format: LIVE_EXPORT_FORMATS.find((format) => format === message.format) ?? 'png',
          ...(typeof message.scale === 'number' ? { scale: message.scale } : {}),
          ...(typeof message.nodeId === 'string' ? { nodeId: message.nodeId } : {}),
          ...(message.transparent === true ? { transparent: true } : {}),
          ...target(message),
        })
        reply({ ok: true, exported })
      } else if (message.type === 'corners') {
        if (!source.corners) return reply({ ok: false, error: 'Corners are not available.' })
        const corners = await source.corners({
          html: String(message.html),
          ...(typeof message.id === 'string' ? { id: message.id } : {}),
          ...(typeof message.width === 'number' ? { width: message.width } : {}),
          ...target(message),
        })
        reply({ ok: true, corners })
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
      lastComments = ''
      const documents = source.documents()
      const shown = source.shown?.()
      const project = source.project?.()
      lastDocuments = JSON.stringify([documents, shown, project])
      send({
        type: 'hello',
        protocol: LIVE_PROTOCOL,
        documents,
        capabilities: {
          capture: Boolean(source.capture),
          comments: Boolean(source.comments),
          ...(source.export ? { export: true } : {}),
          ...(source.corners ? { corners: true } : {}),
        },
        ...(shown ? { shown } : {}),
        ...(project ? { project } : {}),
      })
      if (socket !== current) return
      setStatus('connected')
      publish()
    })
    current.addEventListener('message', (event) => {
      if (socket !== current || typeof event.data !== 'string') return
      let message: LiveServerMessage | LiveServerError | LiveServerActivity
      try {
        message = JSON.parse(event.data) as LiveServerMessage | LiveServerError | LiveServerActivity
      } catch {
        return
      }
      if (message?.type === 'activity') {
        if (message.activity && typeof message.activity === 'object') {
          options.onActivity?.(message.activity)
        }
        return
      }
      if (message?.type === 'error') {
        refusal = String(message.message)
        return
      }
      if (message && typeof message === 'object' && typeof message.requestId === 'number') {
        void handle(message)
      }
    })
    current.addEventListener('close', (event) => {
      if (socket !== current) return
      socket = undefined
      // Another protocol version or a project this connection may not reach: retrying would be
      // refused again.
      if (event?.code === LIVE_CLOSE_PROTOCOL || event?.code === LIVE_CLOSE_PROJECT || refusal) {
        closed = true
        setStatus('closed')
        options.onError?.(
          refusal ??
            (event?.code === LIVE_CLOSE_PROJECT
              ? 'The agent server refused this project on this connection.'
              : 'The agent server speaks another version of the live protocol: update canvas4agents and @canvas4agents/mcp to the same version.'),
        )
        return
      }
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
    focus: () => {
      if (status === 'connected') send({ type: 'focus' })
    },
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

/** Bytes of base64 text (the inverse of {@link toBase64}). */
export function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}
