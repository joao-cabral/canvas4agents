import {
  type ArtboardCommand,
  type ArtboardEvent,
  type ArtboardResult,
  COMMAND_KEY,
  DEFAULT_MAX_HTML_BYTES,
  sanitizeArtboardEvent,
} from './protocol.js'

/** Any artboard event except command answers, which {@link ArtboardChannel.send} resolves. */
export type ArtboardChannelEvent = Exclude<ArtboardEvent, { type: 'result' }>

type EventOf<T extends ArtboardChannelEvent['type']> = Extract<ArtboardChannelEvent, { type: T }>

export type ArtboardChannelOptions = {
  /** Called for every event (after validation). */
  onEvent?: (event: ArtboardChannelEvent) => void
  /** Ceiling for HTML in answers; use the same value as the bridge config. Default 400 KB. */
  maxHtmlBytes?: number
  /** A command with no answer in this time resolves `{ ok: false, error: 'timeout' }`. Default 5 s. */
  timeoutMs?: number
  /** Timeout for `thumbnail` and `exportSnapshot`, which copy the whole page. Default 20 s. */
  thumbnailTimeoutMs?: number
  /** Window to listen on (default: the global `window`). */
  window?: Window
}

/**
 * The artboard iframe, or a function that returns the current one: a host that remounts the
 * iframe on every reload (React with a `key`) keeps one channel and passes a getter.
 */
export type ArtboardFrameSource = HTMLIFrameElement | (() => HTMLIFrameElement | null | undefined)

type Pending = { resolve: (result: ArtboardResult) => void; timer?: ReturnType<typeof setTimeout> }

/**
 * Channel with the bridge of ONE artboard iframe. It only listens to messages whose `source` is
 * this iframe's `contentWindow` and whose origin is opaque (`"null"`, the sandbox without
 * `allow-same-origin`): no other artboard or window can speak for this one. Every payload goes
 * through {@link sanitizeArtboardEvent}, and a result only counts when it answers a command
 * pending here.
 *
 * The artboard has an opaque origin, so the host can only post with `targetOrigin: "*"`; what
 * goes out is a command, not host data.
 *
 * ```ts
 * const channel = new ArtboardChannel(iframe, { onEvent: (event) => console.log(event) })
 * const { html } = await channel.send({ type: 'serialize' })
 * channel.dispose()
 * ```
 */
export class ArtboardChannel {
  readonly #frame: ArtboardFrameSource
  readonly #window: Window
  readonly #options: ArtboardChannelOptions
  readonly #pending = new Map<string, Pending>()
  readonly #listeners = new Map<string, Set<(event: ArtboardChannelEvent) => void>>()
  #disposed = false

  constructor(frame: ArtboardFrameSource, options: ArtboardChannelOptions = {}) {
    this.#frame = frame
    this.#options = options
    this.#window = options.window ?? window
    this.#window.addEventListener('message', this.#handle)
  }

  /**
   * Sends a command and resolves with its answer. Never rejects: failures resolve with
   * `ok: false` and an error code (`not_ready`, `timeout`, `reloaded`, `detached`…).
   * `editText` has no timeout: it answers when the person finishes typing.
   */
  send(command: ArtboardCommand): Promise<ArtboardResult> {
    return new Promise<ArtboardResult>((resolve) => {
      const target = this.#target()
      if (this.#disposed || !target) {
        resolve({ ok: false, error: this.#disposed ? 'detached' : 'not_ready' })
        return
      }
      const id = crypto.randomUUID()
      const entry: Pending = { resolve }
      if (command.type !== 'editText') {
        entry.timer = setTimeout(
          () => {
            this.#pending.delete(id)
            resolve({ ok: false, error: 'timeout' })
          },
          command.type === 'thumbnail' || command.type === 'exportSnapshot'
            ? (this.#options.thumbnailTimeoutMs ?? 20_000)
            : (this.#options.timeoutMs ?? 5_000),
        )
      }
      this.#pending.set(id, entry)
      target.postMessage({ [COMMAND_KEY]: 'command', id, command }, '*')
    })
  }

  /** Listens to one event type. Returns a function that removes the listener. */
  on<T extends ArtboardChannelEvent['type']>(
    type: T,
    listener: (event: EventOf<T>) => void,
  ): () => void {
    let set = this.#listeners.get(type)
    if (!set) {
      set = new Set()
      this.#listeners.set(type, set)
    }
    const wrapped = listener as (event: ArtboardChannelEvent) => void
    set.add(wrapped)
    return () => {
      set.delete(wrapped)
    }
  }

  /** Stops listening and resolves every pending command with `detached`. */
  dispose() {
    if (this.#disposed) return
    this.#disposed = true
    this.#window.removeEventListener('message', this.#handle)
    this.#settleAll('detached')
    this.#listeners.clear()
  }

  #target() {
    const frame = typeof this.#frame === 'function' ? this.#frame() : this.#frame
    return frame?.contentWindow ?? null
  }

  #settleAll(error: string) {
    for (const [id, entry] of this.#pending) {
      clearTimeout(entry.timer)
      entry.resolve({ ok: false, error })
      this.#pending.delete(id)
    }
  }

  #handle = (message: MessageEvent) => {
    const source = this.#target()
    if (!source || message.source !== source || message.origin !== 'null') return
    const event = sanitizeArtboardEvent(message.data, {
      maxHtmlBytes: this.#options.maxHtmlBytes ?? DEFAULT_MAX_HTML_BYTES,
    })
    if (!event) return
    if (event.type === 'result') {
      const entry = this.#pending.get(event.id)
      if (!entry) return
      clearTimeout(entry.timer)
      this.#pending.delete(event.id)
      entry.resolve(event.result)
      return
    }
    // A new document (reload): what was pending belonged to the previous one and will not answer.
    if (event.type === 'ready') this.#settleAll('reloaded')
    this.#options.onEvent?.(event)
    const set = this.#listeners.get(event.type)
    if (set) for (const listener of [...set]) listener(event)
  }
}
