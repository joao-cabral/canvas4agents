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
  /** Animation times in ms: one frame each. */
  times?: number[]
}

export type CaptureAnswer = { ok: true; capture: LiveCapture } | { ok: false; error: string }

/** The View asked for the activity this recently: it is open and will take a capture. */
export const CAPTURE_WATCH_MS = 4000
/** How long a capture waits for the View's image. */
export const CAPTURE_TIMEOUT_MS = 30_000
/**
 * A View seen this recently may just be slow to poll (a host that holds the App's calls while a
 * model's call runs, timers slowed down): a capture waits for it instead of failing at once.
 */
export const CAPTURE_RECENT_MS = 10 * 60_000
/** How long a capture waits for a View seen recently to take it. */
export const CAPTURE_PICKUP_MS = 10_000

/**
 * No Studio in the chat takes the capture: the server reaches the App only while the whole
 * Studio is shown (the card in the conversation does not draw artboards).
 */
export const CAPTURE_NOT_OPEN =
  'The Studio app is not shown in the chat, so nothing can capture the artboard: an MCP App can draw only while the whole Studio is on screen (not its card in the conversation). Call canvas_open to show it; if the chat shows only its card, ask the user to click "Open" (or an artboard) on it. Then try again.'

type Waiting = CaptureRequest & {
  project: string
  handed: boolean
  resolve: (capture: LiveCapture) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
  pickup?: ReturnType<typeof setTimeout>
}

export class CaptureQueue {
  readonly #waiting = new Map<number, Waiting>()
  readonly #seen = new Map<string, number>()
  readonly #timeoutMs: number
  readonly #watchMs: number
  readonly #recentMs: number
  readonly #pickupMs: number
  readonly #now: () => number
  #next = 1

  constructor(
    options: {
      timeoutMs?: number
      watchMs?: number
      recentMs?: number
      pickupMs?: number
      now?: () => number
    } = {},
  ) {
    this.#timeoutMs = options.timeoutMs ?? CAPTURE_TIMEOUT_MS
    this.#watchMs = options.watchMs ?? CAPTURE_WATCH_MS
    this.#recentMs = options.recentMs ?? CAPTURE_RECENT_MS
    this.#pickupMs = options.pickupMs ?? CAPTURE_PICKUP_MS
    this.#now = options.now ?? Date.now
  }

  /** Whether a View of the project asked for its activity lately. */
  watching(project: string): boolean {
    const at = this.#seen.get(project)
    return at !== undefined && this.#now() - at <= this.#watchMs
  }

  /** Whether a View of the project polled lately enough that it may still be open. */
  seenRecently(project: string): boolean {
    const at = this.#seen.get(project)
    return at !== undefined && this.#now() - at <= this.#recentMs
  }

  /**
   * Asks the project's View for an image. With no View polling now, one seen recently gets
   * {@link CAPTURE_PICKUP_MS} to take it; with none, it rejects at once.
   */
  request(project: string, request: Omit<CaptureRequest, 'requestId'>): Promise<LiveCapture> {
    const watching = this.watching(project)
    if (!watching && !this.seenRecently(project)) {
      return Promise.reject(new Error(CAPTURE_NOT_OPEN))
    }
    const requestId = this.#next++
    return new Promise<LiveCapture>((resolve, reject) => {
      const fail = (message: string) => {
        const waiting = this.#waiting.get(requestId)
        if (!waiting) return
        this.#waiting.delete(requestId)
        clearTimeout(waiting.timer)
        clearTimeout(waiting.pickup)
        reject(new Error(message))
      }
      const timer = setTimeout(
        () => fail('The Studio in the chat did not send the image in time. Try again.'),
        this.#timeoutMs,
      )
      const pickup = watching
        ? undefined
        : setTimeout(() => {
            if (!this.#waiting.get(requestId)?.handed) fail(CAPTURE_NOT_OPEN)
          }, this.#pickupMs)
      this.#waiting.set(requestId, {
        ...request,
        requestId,
        project,
        handed: false,
        resolve,
        reject,
        timer,
        ...(pickup ? { pickup } : {}),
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
      clearTimeout(waiting.pickup)
      const { requestId, file, id, rect, width, times } = waiting
      out.push({
        requestId,
        file,
        id,
        ...(rect ? { rect } : {}),
        ...(width ? { width } : {}),
        ...(times ? { times } : {}),
      })
    }
    return out
  }

  /** The View's image (or why it has none). `false` for a request that is gone. */
  answer(project: string, requestId: number, answer: CaptureAnswer): boolean {
    const waiting = this.#waiting.get(requestId)
    if (!waiting || waiting.project !== project) return false
    this.#waiting.delete(requestId)
    clearTimeout(waiting.timer)
    clearTimeout(waiting.pickup)
    if (answer.ok) waiting.resolve(answer.capture)
    else waiting.reject(new Error(answer.error))
    return true
  }
}

/**
 * canvas_capture through the Studio in a chat, for a server that may also have a browser editor
 * on a live hub (`liveEditor`: one is connected). The chat's Studio takes it whenever it was
 * shown lately, whatever the host's display mode; `undefined` leaves it to the browser editor
 * when only that one is around.
 */
export function captureThroughChat(
  queue: CaptureQueue,
  project: string,
  request: Omit<CaptureRequest, 'requestId'>,
  liveEditor: boolean,
): Promise<LiveCapture | undefined> {
  if (liveEditor && !queue.seenRecently(project)) return Promise.resolve(undefined)
  return queue.request(project, request)
}
