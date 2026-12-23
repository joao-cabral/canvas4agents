// The Studio's host adapter in an MCP App: what the person does in the Studio reaches the chat.
// A note the person sends (a comment for the agent, "Chat" on an element or artboard, a design
// pass) becomes a chat message (`ui/message`): the host starts a turn. What the person points at
// (the selection) and the comments they leave become the model's context
// (`ui/update-model-context`): the agent knows what "this" is in their next message. Each is used
// only when the host offers it; never by the host's name.

import { EXPORT_MIME } from 'canvas4agents/export'
import type {
  StudioDownloadResult,
  StudioHostAdapter,
  StudioOutMessage,
  StudioPostResult,
} from '../api.js'
import { base64Of } from './base64.js'

type TextBlock = { type: 'text'; text: string }

/** What `mcpHostAdapter` needs of an ext-apps `App` (connected). */
export type McpHostApp = {
  getHostCapabilities():
    | {
        message?: object
        updateModelContext?: object
        downloadFile?: object
        openLinks?: object
      }
    | undefined
  sendMessage(params: { role: 'user'; content: TextBlock[] }): Promise<{ isError?: boolean }>
  updateModelContext(params: {
    content?: TextBlock[]
    structuredContent?: Record<string, unknown>
  }): Promise<unknown>
  downloadFile(params: {
    contents: {
      type: 'resource'
      resource: { uri: string; mimeType?: string; blob: string }
    }[]
  }): Promise<{ isError?: boolean }>
  openLink(params: { url: string }): Promise<{ isError?: boolean }>
}

export type McpHostOptions = {
  /** The agent's name in the status texts. Default "The agent". */
  agentName?: string
  /**
   * The host's name in the status texts, as its handshake gives it (`hostInfo.name` of
   * `ui/initialize`, `app.getHostVersion()?.name`); never a guess. Default "the chat".
   */
  hostName?: string
  /** Notes sent within this many ms go as one message. Default 300. */
  batchDelay?: number
  /** The context goes to the host once the selection held this long, in ms. Default 400. */
  contextDelay?: number
  /** A call the host refused or failed (for a log). */
  onError?: (what: string, error: unknown) => void
}

/** What the host offers, as the adapter uses it. */
export type McpHostFeatures = {
  /** `ui/message`: notes start a turn in the chat. */
  message: boolean
  /** `ui/update-model-context`: the selection and comments reach the agent's context. */
  context: boolean
  /** `ui/download-file`: exports are saved by the host. */
  download: boolean
  /** `ui/open-link`. */
  links: boolean
}

export type McpHostAdapter = StudioHostAdapter & {
  readonly features: McpHostFeatures
  /** Opens a URL through the host; `false` when it cannot or refused. */
  openLink(url: string): Promise<boolean>
  /** Stops the timers (the View is closing). */
  dispose(): void
}

/** A note message: the fields of a `ContextItem` and its rendered `note`. */
type Note = { type: string; note?: { title?: string; text?: string }; [key: string]: unknown }

/** Notes the person sends to the chat (a turn), as opposed to context. */
const SENT = new Set(['comment', 'element', 'artboard', 'design'])
/** Notes Chat sends only with the person's instruction, where it asks for one. */
const ASKED = new Set(['element', 'artboard'])
/** How many kept proposals the context remembers. */
const CHOICES = 3
/** How the context block starts. */
export const CONTEXT_ONLY =
  "Context only, not a request: do not act on it or mention it unless the person's own message refers to it."

const MIME: Record<string, string> = EXPORT_MIME

const str = (value: unknown) => (typeof value === 'string' ? value : '')

/** The text of a `design` message: the pass asked for, or the findings to fix. */
export function designText(message: Record<string, unknown>): string {
  const where = `the artboard "${str(message.name)}" (id ${str(message.artboard)}) in the file "${str(message.file)}" of the canvas4agents canvas`
  const lines = Array.isArray(message.lines) ? message.lines.map(String) : []
  if (message.command === 'fix') {
    return (
      `Fix the design-check findings of ${where}. Read it with canvas_describe or canvas_read first.` +
      (lines.length ? `\n\n${lines.join('\n')}` : '')
    )
  }
  return `Do a ${str(message.command)} pass on ${where}. Read it with canvas_describe or canvas_read first.`
}

/** A note's text for the chat: the person's instruction first, when it has one. */
export function noteText(message: Note): string {
  if (message.type === 'design') return designText(message)
  const instruction = str(message.instruction).trim()
  return instruction ? `${instruction}\n\n${str(message.note?.text)}` : str(message.note?.text)
}

/** Several notes as one message. */
export function batchText(notes: readonly Note[]): string {
  if (notes.length === 1) return noteText(notes[0] as Note)
  const parts = notes.map((note, index) => {
    const title = str(note.note?.title) || (note.type === 'design' ? 'Design pass' : 'Note')
    return `${index + 1}. ${title}\n${noteText(note)}`
  })
  return `${notes.length} notes from the canvas4agents Studio:\n\n${parts.join('\n\n')}`
}

/** Where a note's artboard is, as the context names it. */
function placeText(note: Note): string {
  const file = str(note.file)
  return `the artboard "${str(note.name) || str(note.artboard)}" (id ${str(note.artboard)})${file ? ` in the file "${file}"` : ''}`
}

/**
 * The selection as the context says it: what it is, and the ids the tools take as facts (a note's
 * own text says what to do with it, for a message the person sends).
 */
export function selectionText(note: Note): string {
  const where = placeText(note)
  const read = 'canvas_describe or canvas_read give its current version'
  if (note.nodeId === undefined || note.nodeId === null) return `${where}; ${read}.`
  const selector = str(note.selector)
  const html = str(note.html)
  return (
    `the element with nodeId "${str(note.nodeId)}"${selector ? ` (\`${selector}\`)` : ''} in ${where}; ` +
    `canvas_apply takes that nodeId, and ${read}.${html ? `\n\n${html}` : ''}`
  )
}

/** A kept proposal or an artboard moved by hand, as a fact for the context. */
export function referenceText(note: Note): string {
  const where = placeText(note)
  if (note.type === 'choice') {
    const removed = Array.isArray(note.removed) ? note.removed.map(String) : []
    return (
      `For reference: the person kept the proposal ${where}, from the group "${str(note.group)}"` +
      (removed.length
        ? `; the other ${removed.length === 1 ? 'proposal' : 'proposals'} (${removed.join(', ')}) ${removed.length === 1 ? 'was' : 'were'} deleted`
        : '') +
      (note.replaced
        ? `. It replaces the design it started from (${str(note.replaced)}), deleted too`
        : '') +
      '. It is the version they chose; canvas_describe or canvas_read give its current state.'
    )
  }
  const place = str(note.place)
  return (
    `For reference: the person moved ${where} by hand${place ? `; it is now in ${place}` : ''}. ` +
    'The layoutVersion known before is out of date; canvas_describe without an id gives the new one.'
  )
}

/** The fields of a note the context carries (the item, without the rendered note). */
function fieldsOf(note: Note): Record<string, unknown> {
  const { note: rendered, ...fields } = note
  void rendered
  return fields
}

/**
 * The Studio's {@link StudioHostAdapter} on an ext-apps `App`, after `connect()`:
 * - notes the person sends (`comment`, `element`, `artboard`, `design`) → `ui/message`, the ones
 *   sent within `batchDelay`, or while the host waits for the person to allow one, as a single
 *   message. Without `message`: into the model's context, and the status line says the agent sees
 *   it with the next message. With `message`, `askInstruction`: Chat asks the person what to do
 *   first, and the message starts with it.
 * - the selection, the comments left in the Studio, kept proposals and the last artboard moved
 *   by hand → one context block (`ui/update-model-context`), which replaces the last, once the
 *   selection settles.
 * - exports → `ui/download-file` when offered (else the Studio saves them in the project).
 * With neither `message` nor `updateModelContext`, `chat` is `false`: the Studio hides its Chat
 * and "Send to the agent" actions.
 */
export function mcpHostAdapter(app: McpHostApp, options: McpHostOptions = {}): McpHostAdapter {
  const capabilities = app.getHostCapabilities() ?? {}
  const features: McpHostFeatures = {
    message: Boolean(capabilities.message),
    context: Boolean(capabilities.updateModelContext),
    download: Boolean(capabilities.downloadFile),
    links: Boolean(capabilities.openLinks),
  }
  const agent = options.agentName ?? 'The agent'
  // The host's own name only when its handshake gave one.
  const hostName = options.hostName?.trim()
  const chatName = hostName || 'the chat'
  const batchDelay = options.batchDelay ?? 300
  const contextDelay = options.contextDelay ?? 400
  const failed = (what: string, error: unknown) => options.onError?.(what, error)

  // Notes for the chat: queued, then sent as one message.
  let queue: { note: Note; done: (sent: boolean) => void }[] = []
  let batchTimer: ReturnType<typeof setTimeout> | undefined
  let sending = false

  const flush = async () => {
    batchTimer = undefined
    if (sending || !queue.length) return
    const batch = queue
    queue = []
    sending = true
    let sent = false
    try {
      const answer = await app.sendMessage({
        role: 'user',
        content: [{ type: 'text', text: batchText(batch.map((entry) => entry.note)) }],
      })
      sent = !answer?.isError
    } catch (error) {
      failed('message', error)
    }
    sending = false
    for (const entry of batch) entry.done(sent)
    // Notes that came while the host waited go now, together.
    if (queue.length) void flush()
  }

  // The context: the place, the selection, the comments left, kept proposals, notes not sent.
  let place: { project?: string; file?: string } = {}
  let selection: Note | null = null
  let comments: Note[] = []
  let choices: Note[] = []
  /** The last artboard the person moved: the layout the agent knew is old. */
  let moved: Note | null = null
  let pending: Note[] = []
  let contextTimer: ReturnType<typeof setTimeout> | undefined
  let lastContext = ''

  const contextText = () => {
    const parts = [
      // The block reaches the agent with every message: it must not read as one.
      CONTEXT_ONLY,
      `The person has the canvas4agents Studio open in this chat${place.project ? ` (project ${place.project}${place.file ? `, file ${place.file}` : ''})` : ''}. What they point at there:`,
    ]
    parts.push(
      selection
        ? `Currently selected (what "this" means if their message says "this"): ${selectionText(selection)}`
        : 'Nothing selected now.',
    )
    if (pending.length) {
      parts.push(
        `Notes they sent to you from the Studio:\n\n${pending.map((note) => noteText(note)).join('\n\n')}`,
      )
    }
    if (comments.length) {
      parts.push(
        `Comments they left on the canvas (not sent to you; answer them only if they ask):\n\n${comments.map((note) => noteText(note)).join('\n\n')}`,
      )
    }
    if (choices.length) parts.push(choices.map(referenceText).join('\n\n'))
    if (moved) parts.push(referenceText(moved))
    return parts.join('\n\n')
  }

  const pushContext = async () => {
    contextTimer = undefined
    const text = contextText()
    if (text === lastContext) return
    lastContext = text
    try {
      await app.updateModelContext({
        content: [{ type: 'text', text }],
        structuredContent: {
          studio: {
            ...place,
            selection: selection ? fieldsOf(selection) : null,
            comments: comments.map(fieldsOf),
            notes: pending.map(fieldsOf),
            kept: choices.map(fieldsOf),
            moved: moved ? fieldsOf(moved) : null,
          },
        },
      })
    } catch (error) {
      lastContext = ''
      failed('context', error)
    }
  }
  const scheduleContext = (delay = contextDelay) => {
    if (!features.context) return
    clearTimeout(contextTimer)
    contextTimer = setTimeout(() => void pushContext(), delay)
  }

  const send = (note: Note): StudioPostResult | Promise<StudioPostResult> => {
    if (features.message) {
      return new Promise((resolve) => {
        queue.push({ note, done: resolve })
        if (!sending && !batchTimer) batchTimer = setTimeout(() => void flush(), batchDelay)
      })
    }
    if (features.context) {
      pending = [...pending, note].slice(-10)
      scheduleContext(0)
      return Promise.resolve(`${agent} sees this with your next message in ${chatName}`)
    }
    return false
  }

  const adapter: McpHostAdapter = {
    features,
    chat: features.message || features.context,
    ...(features.message
      ? {
          sendNotice: `Sending to ${chatName}: allow the message if ${chatName} asks you`,
          // A message is a whole turn: Chat asks for the instruction first.
          askInstruction: true,
          instructionPlaceholder: features.context
            ? `Ask the agent about this… or type in ${chatName}`
            : 'Ask the agent about this…',
        }
      : {}),

    post(message: StudioOutMessage): StudioPostResult | Promise<StudioPostResult> {
      const note = message as Note
      switch (message.type) {
        case 'hello':
          place = {
            ...(message.project ? { project: message.project } : {}),
            ...(message.file ? { file: message.file } : {}),
          }
          return true
        case 'files':
          place = { project: message.project, file: message.file }
          scheduleContext()
          return features.context
        case 'selection':
          selection = message.artboard ? note : null
          scheduleContext()
          return features.context
        case 'comments':
          comments = message.comments as Note[]
          scheduleContext()
          return features.context
        case 'choice':
          choices = [...choices, note].slice(-CHOICES)
          scheduleContext(0)
          return features.context
        case 'move':
          moved = note
          scheduleContext(0)
          return features.context
        default:
          if (!SENT.has(message.type)) return false
          // Where Chat asks first, an element or artboard without the person's words would open
          // an empty turn (an older caller): refused.
          if (adapter.askInstruction && ASKED.has(message.type) && !str(note.instruction).trim()) {
            return false
          }
          return send(note)
      }
    },

    ...(features.download
      ? {
          async download(name: string, blob: Blob): Promise<StudioDownloadResult> {
            const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
            const answer = await app.downloadFile({
              contents: [
                {
                  type: 'resource',
                  resource: {
                    uri: `file:///${encodeURIComponent(name)}`,
                    mimeType: blob.type || MIME[extension] || 'application/octet-stream',
                    blob: await base64Of(blob),
                  },
                },
              ],
            })
            if (answer?.isError) throw new Error(`${chatName} did not save it`)
            return { name, label: `Saved ${name} through ${chatName}` }
          },
        }
      : {}),

    async openLink(url: string) {
      if (!features.links) return false
      try {
        const answer = await app.openLink({ url })
        return !answer?.isError
      } catch (error) {
        failed('link', error)
        return false
      }
    },

    dispose() {
      clearTimeout(batchTimer)
      clearTimeout(contextTimer)
      for (const entry of queue) entry.done(false)
      queue = []
    },
  }
  return adapter
}
