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
  /** Being looked for in the store: not worth loading to render one yet. */
  looking?: ReadonlySet<string>
  /** With a still too small or not whole for how it shows: drawn again after the others. */
  improvable?: ReadonlySet<string>
  /** Live when the canvas zoomed out: they stay so until they have the still they need. */
  leaving?: ReadonlySet<string>
  /** The camera is moving: no artboard wakes only for a better still. */
  moving?: boolean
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

/** Whether an artboard is on the screen, or within `margin` (a fraction of its size) of it. */
export function onScreen(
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

/** How far (screen px) an artboard is from the middle of the canvas; 0 when it covers it. */
function fromCenter(
  item: ResidencyItem,
  camera: ResidencyInput['camera'],
  box: ResidencyInput['box'],
) {
  const left = camera.x + item.left * camera.zoom
  const top = camera.y + (item.top ?? 0) * camera.zoom
  const away = (start: number, size: number, middle: number) =>
    Math.max(start - middle, middle - start - size, 0)
  return Math.hypot(
    away(left, item.width * camera.zoom, box.width / 2),
    away(top, item.height * camera.zoom, box.height / 2),
  )
}

/**
 * Decides the live artboards. Those that only need to be live to RENDER their still (zoomed out,
 * on screen, no fresh still) wait in a one-at-a-time queue: measured, four live artboards at once
 * leave the iframes' process at their peak memory even after all of them become stills (the
 * browser does not give that memory back), while one at a time stays near the cost of one. The
 * nearest to the middle of the screen goes first; while it waits its turn, the artboard shows the
 * still it had, or its background color.
 */
export function liveArtboards(input: ResidencyInput): Set<string> {
  const { camera, box, pinned, focused, fresh, failed, previous, zoomedOut, hold } = input
  const live = new Set<string>()
  const { improvable, leaving, moving = false } = input
  const waiting: { id: string; distance: number }[] = []
  const better: { id: string; distance: number }[] = []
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
      else if (!input.looking?.has(id)) {
        waiting.push({ id, distance: fromCenter(item, camera, box) })
      }
    } else if (zoomedOut && visible) {
      const improves = improvable?.has(id) && !input.looking?.has(id)
      if (wasLive && leaving?.has(id) && (moving || improves)) live.add(id)
      // One already loaded goes on, also as the camera moves: it would load again, and when its own
      // height is what moves the camera (a fit), never get to be drawn.
      else if (improves && (wasLive || !moving)) {
        better.push({ id, distance: wasLive ? -1 : fromCenter(item, camera, box) })
      }
    }
  }
  waiting.sort((a, b) => a.distance - b.distance)
  const next = waiting[0]
  if (!generating && next) live.add(next.id)
  if (!generating && !next) {
    better.sort((a, b) => a.distance - b.distance)
    if (better[0]) live.add(better[0].id)
  }
  return live
}
