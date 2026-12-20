// The MCP Apps messages between a host and a View that runs inside the page zoom shell's frame
// (page-zoom-shell.ts). The View's App posts to its parent, the shell; the shell passes every
// JSON-RPC message on, both ways, unchanged but for sizes: the host measures in the shell's CSS
// px, the frame in px `zoom` times as many (the frame is at 100% while the page is at `zoom`).
// No DOM here.

type Json = Record<string, unknown>

/** A JSON-RPC message (MCP Apps speak JSON-RPC 2.0 over `postMessage`). */
export function isJsonRpc(data: unknown): data is Json {
  return Boolean(data) && typeof data === 'object' && (data as Json).jsonrpc === '2.0'
}

const SIZE_KEYS = ['width', 'height', 'maxWidth', 'maxHeight'] as const
const INSET_KEYS = ['top', 'right', 'bottom', 'left'] as const

function scaleNumbers(value: unknown, keys: readonly string[], by: number): unknown {
  if (!value || typeof value !== 'object') return value
  const out: Json = { ...(value as Json) }
  for (const key of keys) {
    const number = out[key]
    if (typeof number === 'number' && Number.isFinite(number)) out[key] = number * by
  }
  return out
}

/** The host's sizes (`containerDimensions`, `safeAreaInsets`) in the frame's px. */
export function scaleHostContext<T>(context: T, zoom: number): T {
  if (!context || typeof context !== 'object' || zoom === 1) return context
  const out: Json = { ...(context as Json) }
  if ('containerDimensions' in out) {
    out.containerDimensions = scaleNumbers(out.containerDimensions, SIZE_KEYS, zoom)
  }
  if ('safeAreaInsets' in out)
    out.safeAreaInsets = scaleNumbers(out.safeAreaInsets, INSET_KEYS, zoom)
  return out as T
}

/**
 * The View's size (`ui/notifications/size-changed`) in the host's px, to the nearest whole px: a
 * View that fills its frame reports the frame's height, and rounding up would ask for one px more
 * each time (a frame that keeps growing).
 */
export function scaleViewSize(params: unknown, zoom: number): unknown {
  if (!params || typeof params !== 'object' || zoom === 1) return params
  const out: Json = { ...(params as Json) }
  for (const key of ['width', 'height']) {
    const number = out[key]
    if (typeof number === 'number' && Number.isFinite(number)) out[key] = Math.round(number / zoom)
  }
  return out
}

const SIZE_CHANGED = 'ui/notifications/size-changed'
const CONTEXT_CHANGED = 'ui/notifications/host-context-changed'

export type PageZoomRelayOptions = {
  /** Posts a message to the host (the shell's parent). */
  toHost: (message: Json) => void
  /** Posts a message to the View (the shell's frame). */
  toFrame: (message: Json) => void
  /** The page zoom now. */
  zoom: () => number
}

export type PageZoomRelay = {
  /** A message the View posted. Returns `false` when it is not JSON-RPC (not relayed). */
  fromFrame(data: unknown): boolean
  /** A message the host posted. Returns `false` when it is not JSON-RPC (not relayed). */
  fromHost(data: unknown): boolean
  /** The View can take messages now: the host's messages held until then go. */
  frameReady(): void
  /** The page zoom changed: the View gets the host's sizes again, the host the View's size. */
  zoomChanged(): void
}

/**
 * Relays MCP Apps messages between the host and the View in the shell's frame. Requests,
 * results and notifications pass unchanged (ids included, so the App and the host match their
 * answers as without the shell), except the sizes: the host context's `containerDimensions` and
 * `safeAreaInsets` (in the `ui/initialize` result and in `host-context-changed`) are multiplied
 * by the zoom, the View's `size-changed` divided by it, and both are sent again when the zoom
 * changes. The host's messages wait until `frameReady`.
 */
export function createPageZoomRelay(options: PageZoomRelayOptions): PageZoomRelay {
  let ready = false
  let held: Json[] = []
  /** The host's sizes as the host gave them (merged), to send again at another zoom. */
  let hostSizes: Json = {}
  /** The View's last size as the View measured it. */
  let viewSize: unknown

  const keepSizes = (context: unknown) => {
    if (!context || typeof context !== 'object') return
    const value = context as Json
    if (value.containerDimensions !== undefined)
      hostSizes = { ...hostSizes, containerDimensions: value.containerDimensions }
    if (value.safeAreaInsets !== undefined)
      hostSizes = { ...hostSizes, safeAreaInsets: value.safeAreaInsets }
  }

  const deliver = (message: Json) => {
    if (ready) options.toFrame(message)
    else held.push(message)
  }

  return {
    fromFrame(data) {
      if (!isJsonRpc(data)) return false
      if (data.method === SIZE_CHANGED) {
        viewSize = data.params
        options.toHost({ ...data, params: scaleViewSize(data.params, options.zoom()) })
      } else options.toHost(data)
      return true
    },

    fromHost(data) {
      if (!isJsonRpc(data)) return false
      const zoom = options.zoom()
      const result = data.result as Json | undefined
      if (result && typeof result === 'object' && result.hostContext) {
        keepSizes(result.hostContext)
        deliver({
          ...data,
          result: { ...result, hostContext: scaleHostContext(result.hostContext, zoom) },
        })
      } else if (data.method === CONTEXT_CHANGED) {
        keepSizes(data.params)
        deliver({ ...data, params: scaleHostContext(data.params, zoom) })
      } else deliver(data)
      return true
    },

    frameReady() {
      if (ready) return
      ready = true
      const waiting = held
      held = []
      for (const message of waiting) options.toFrame(message)
    },

    zoomChanged() {
      const zoom = options.zoom()
      if (Object.keys(hostSizes).length) {
        deliver({
          jsonrpc: '2.0',
          method: CONTEXT_CHANGED,
          params: scaleHostContext(hostSizes, zoom),
        })
      }
      if (viewSize !== undefined) {
        options.toHost({
          jsonrpc: '2.0',
          method: SIZE_CHANGED,
          params: scaleViewSize(viewSize, zoom),
        })
      }
    },
  }
}
