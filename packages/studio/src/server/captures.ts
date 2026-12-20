// canvas_capture without a live editor: the Studio inside a chat (the MCP App's View) cannot be
// reached by the server, so a capture waits here until the View asks for the agent's activity
// (every second while it is open), takes it, draws the artboard and sends the image back.
import type { LiveCapture, LiveRect } from 'canvas4agents/agent'

/** A capture the View should draw: `file` is a slug of the project, `id` an artboard id in it. */
export type CaptureRequest = {
  requestId: number
  file: string
  id: string
  rect?: LiveRect
  width?: number
}

export type CaptureAnswer = { ok: true; capture: LiveCapture } | { ok: false; error: string }

/** The View asked for the activity this recently: it is open and will take a capture. */
export const CAPTURE_WATCH_MS = 4000
/** How long a capture waits for the View's image. */
export const CAPTURE_TIMEOUT_MS = 30_000

export const CAPTURE_NOT_OPEN =
  'The Studio in the chat is not open, so it cannot capture the artboard. Show it with canvas_open, ask the user to open it ("Open the Studio") and try again.'

type Waiting = CaptureRequest & {
  project: string
  handed: boolean
  resolve: (capture: LiveCapture) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

export class CaptureQueue {
  readonly #waiting = new Map<number, Waiting>()
  readonly #seen = new Map<string, number>()
  readonly #timeoutMs: number
  readonly #watchMs: number
  readonly #now: () => number
  #next = 1

  constructor(options: { timeoutMs?: number; watchMs?: number; now?: () => number } = {}) {
    this.#timeoutMs = options.timeoutMs ?? CAPTURE_TIMEOUT_MS
    this.#watchMs = options.watchMs ?? CAPTURE_WATCH_MS
    this.#now = options.now ?? Date.now
  }

  /** Whether a View of the project asked for its activity lately. */
  watching(project: string): boolean {
    const at = this.#seen.get(project)
    return at !== undefined && this.#now() - at <= this.#watchMs
  }

  /** Asks the project's View for an image; rejects at once when no View is open. */
  request(project: string, request: Omit<CaptureRequest, 'requestId'>): Promise<LiveCapture> {
    if (!this.watching(project)) return Promise.reject(new Error(CAPTURE_NOT_OPEN))
    const requestId = this.#next++
    return new Promise<LiveCapture>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#waiting.delete(requestId)
        reject(new Error('The Studio in the chat did not send the image in time. Try again.'))
      }, this.#timeoutMs)
      this.#waiting.set(requestId, {
        ...request,
        requestId,
        project,
        handed: false,
        resolve,
        reject,
        timer,
      })
    })
  }

  /** The View's poll: it is open, and takes the captures not handed out yet (each once). */
  take(project: string): CaptureRequest[] {
    this.#seen.set(project, this.#now())
    const out: CaptureRequest[] = []
    for (const waiting of this.#waiting.values()) {
      if (waiting.project !== project || waiting.handed) continue
      waiting.handed = true
      const { requestId, file, id, rect, width } = waiting
      out.push({ requestId, file, id, ...(rect ? { rect } : {}), ...(width ? { width } : {}) })
    }
    return out
  }

  /** The View's image (or why it has none). `false` for a request that is gone. */
  answer(project: string, requestId: number, answer: CaptureAnswer): boolean {
    const waiting = this.#waiting.get(requestId)
    if (!waiting || waiting.project !== project) return false
    this.#waiting.delete(requestId)
    clearTimeout(waiting.timer)
    if (answer.ok) waiting.resolve(answer.capture)
    else waiting.reject(new Error(answer.error))
    return true
  }
}
