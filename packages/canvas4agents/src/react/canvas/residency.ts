/**
 * Which artboards stay live (iframe with the bridge) and which become a still image.
 *
 * Each live artboard costs tens of MB (DOM, layout, decoded images and the GPU raster, which at a
 * far zoom covers everything shown); a low-resolution still (the bridge's `thumbnail` command)
 * costs a few MB. So only the artboard in use and the ones on screen stay live; zoomed far out,
 * not even those (nobody edits at 25%).
 *
 * Nothing becomes a still without a fresh still to show (`fresh`): without one the artboard stays
 * live, as it would without virtualization (also the path when the browser cannot render one,
 * `failed`). Margins and the zoom threshold have hysteresis so the switch does not flicker at the
 * edge of the screen or the threshold.
 */

/** Below this zoom the canvas is zoomed out (every artboard a still)... */
export const ZOOMED_OUT_ENTER = 0.45
/** ...and it only leaves that mode from this zoom up. The 50% preset already edits. */
export const ZOOMED_OUT_LEAVE = 0.5

/**
 * Margin (fraction of the canvas size) in which an artboard out of view already wakes: the
 * document loads before it enters, without waking the whole neighbour on every pan...
 */
const ENTER_MARGIN = 0.25
/** ...and the wider margin in which a live one stays live, so panning at the edge does not flicker. */
const KEEP_MARGIN = 0.6

/** An artboard's world rect; `top` is 0 when absent (one row). */
export type ResidencyItem = {
  id: string
  left: number
  top?: number
  width: number
  height: number
}

export type ResidencyInput = {
  items: readonly ResidencyItem[]
  camera: { x: number; y: number; zoom: number }
  box: { width: number; height: number }
  /** Live at any zoom: the selection, an open panel or comment thread, the one just clicked. */
  pinned: ReadonlySet<string>
  /** Live when not zoomed out, even off screen (the chosen artboard). */
  focused: ReadonlySet<string>
  /** Have a still of their current content: only these may stop being live. */
  fresh: ReadonlySet<string>
  /** The bridge could not render a still of the current content. */
  failed: ReadonlySet<string>
  /** Live in the previous decision. */
  previous: ReadonlySet<string>
  zoomedOut: boolean
  /** A drag or resize in progress: no live artboard becomes a still mid-gesture. */
  hold: boolean
}

/** Zoomed-out mode with hysteresis: enters below `ZOOMED_OUT_ENTER`, leaves from `ZOOMED_OUT_LEAVE`. */
export function nextZoomedOut(zoom: number, previous: boolean) {
  return previous ? zoom < ZOOMED_OUT_LEAVE : zoom < ZOOMED_OUT_ENTER
}

function onScreen(
  item: ResidencyItem,
  camera: ResidencyInput['camera'],
  box: ResidencyInput['box'],
  margin: number,
) {
  const left = camera.x + item.left * camera.zoom
  const top = camera.y + (item.top ?? 0) * camera.zoom
  const right = left + item.width * camera.zoom
  const bottom = top + item.height * camera.zoom
  const dx = box.width * margin
  const dy = box.height * margin
  return right >= -dx && left <= box.width + dx && bottom >= -dy && top <= box.height + dy
}

/**
 * Decides the live artboards. Those that only need to be live to RENDER their still (zoomed out,
 * on screen, no fresh still) wait in a one-at-a-time queue: measured, four live artboards at once
 * leave the iframes' process at their peak memory even after all of them become stills (the
 * browser does not give that memory back), while one at a time stays near the cost of one. While
 * it waits its turn, the artboard shows blank at its size.
 */
export function liveArtboards(input: ResidencyInput): Set<string> {
  const { camera, box, pinned, focused, fresh, failed, previous, zoomedOut, hold } = input
  const live = new Set<string>()
  const waiting: string[] = []
  let generating = false
  for (const item of input.items) {
    const { id } = item
    const wasLive = previous.has(id)
    const visible = onScreen(item, camera, box, wasLive ? KEEP_MARGIN : ENTER_MARGIN)
    const wanted = pinned.has(id) || (!zoomedOut && (focused.has(id) || visible))
    if (wanted) {
      live.add(id)
    } else if (wasLive && (hold || !fresh.has(id))) {
      // Only leaves live with its still ready (and outside a gesture); until then it holds the
      // queue's turn. One that cannot render stays live but does not hold the queue.
      live.add(id)
      if (!fresh.has(id) && !failed.has(id)) generating = true
    } else if (zoomedOut && visible && !fresh.has(id)) {
      if (failed.has(id)) live.add(id)
      else waiting.push(id)
    }
  }
  const next = waiting[0]
  if (!generating && next) live.add(next)
  return live
}
