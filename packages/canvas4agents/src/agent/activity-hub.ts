import type {
  ActivityMessage,
  AgentEvent,
  AgentEventInput,
  AgentStatus,
  Draft,
} from './activity.js'

/** Events kept to replay to a page that reconnects. */
export const EVENT_LIMIT = 50
/** A reconnecting page gets the events of the last this many ms again, not older ones. */
export const REPLAY_MS = 5000
/**
 * A busy session that sent no signal (tool call or turn event) for this long counts as idle, so a
 * lost end event cannot keep the glow on forever.
 */
export const BUSY_STALE_MS = 10 * 60_000

type Listener = (message: ActivityMessage) => void

interface SessionState {
  project: string
  busy: boolean
  at: number
}

/**
 * The events and turn state of every project, once per process: tools publish events
 * (`onActivity` of `createCanvasTools`), the host reports when a session that used them starts
 * and ends a turn, and editors subscribe (server-sent events with {@link sse}, or the live
 * session). Turn tracking is optional: a host without turn events gets events only.
 */
export class ActivityHub {
  #seq = 0
  #events: AgentEvent[] = []
  #listeners = new Map<string, Set<Listener>>()
  #all = new Set<Listener>()
  #sessions = new Map<string, SessionState>()
  #stoppers = new Map<string, (sessionID: string) => Promise<boolean>>()
  /** Turn events arrive: only then does a tool call mark its session busy. */
  #tracking = false

  publish(input: AgentEventInput, now = Date.now()): AgentEvent {
    const event: AgentEvent = { ...input, id: ++this.#seq, at: now }
    this.#events.push(event)
    if (this.#events.length > EVENT_LIMIT) this.#events.splice(0, this.#events.length - EVENT_LIMIT)
    this.#emit(event.project, { type: 'agent', event })
    return event
  }

  /** Recent events of a project after event `lastId`, for a page that reconnects. */
  since(project: string, lastId: number, now = Date.now()): AgentEvent[] {
    return this.#events.filter(
      (event) => event.project === project && event.id > lastId && now - event.at <= REPLAY_MS,
    )
  }

  /** Every project's messages (a live hub forwarding them to its editors). */
  subscribeAll(listener: Listener): () => void {
    this.#all.add(listener)
    return () => {
      this.#all.delete(listener)
    }
  }

  subscribe(project: string, listener: Listener): () => void {
    const set = this.#listeners.get(project) ?? new Set()
    set.add(listener)
    this.#listeners.set(project, set)
    return () => {
      set.delete(listener)
      if (!set.size) this.#listeners.delete(project)
    }
  }

  /** A session called a tool of this project: its turn is running. */
  touch(project: string, sessionID: string, now = Date.now()): void {
    const session = this.#sessions.get(sessionID)
    const before = this.status(project, now).busy
    this.#sessions.set(sessionID, {
      project,
      busy: this.#tracking || Boolean(session?.busy),
      at: now,
    })
    if (this.status(project, now).busy !== before) this.#emitStatus(project, now)
  }

  /** A session's turn started or ended; sessions that never used a project are ignored. */
  execution(sessionID: string, busy: boolean, now = Date.now()): void {
    this.#tracking = true
    const session = this.#sessions.get(sessionID)
    if (!session) return
    const before = this.status(session.project, now).busy
    session.busy = busy
    session.at = now
    if (this.status(session.project, now).busy !== before) this.#emitStatus(session.project, now)
  }

  /** Artboards being written (`DraftTracker`); not replayed, a page that connects gets the current ones. */
  draft(draft: Draft): void {
    this.#emit(draft.project, { type: 'draft', draft })
  }

  status(project: string, now = Date.now()): AgentStatus {
    const busy = this.#busySessions(project, now).length > 0
    return { busy, canStop: busy && this.#stoppers.has(project) }
  }

  /** How an editor stops the running turn of a project (the host's session interrupt). */
  setStopper(project: string, stop: (sessionID: string) => Promise<boolean>): () => void {
    this.#stoppers.set(project, stop)
    return () => {
      if (this.#stoppers.get(project) === stop) this.#stoppers.delete(project)
    }
  }

  /** Stops every running turn that used this project; answers how many stopped. */
  async stop(project: string, now = Date.now()): Promise<number> {
    const stop = this.#stoppers.get(project)
    if (!stop) return 0
    const results = await Promise.all(
      this.#busySessions(project, now).map((sessionID) => stop(sessionID).catch(() => false)),
    )
    return results.filter(Boolean).length
  }

  #busySessions(project: string, now: number): string[] {
    return [...this.#sessions]
      .filter(([, s]) => s.project === project && s.busy && now - s.at < BUSY_STALE_MS)
      .map(([id]) => id)
  }

  #emitStatus(project: string, now: number): void {
    this.#emit(project, { type: 'status', status: this.status(project, now) })
  }

  #emit(project: string, message: ActivityMessage): void {
    for (const listener of [...(this.#listeners.get(project) ?? []), ...this.#all]) {
      try {
        listener(message)
      } catch {
        // A closed stream; its close handler unsubscribes it.
      }
    }
  }
}

/** One server-sent event. */
export function sse(message: ActivityMessage): string {
  const data = JSON.stringify(
    message.type === 'agent'
      ? message.event
      : message.type === 'status'
        ? message.status
        : message.draft,
  )
  const id = message.type === 'agent' ? `id: ${message.event.id}\n` : ''
  return `${id}event: ${message.type}\ndata: ${data}\n\n`
}
