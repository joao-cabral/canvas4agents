// The canvas camera as a control hosts can hold (`editor.camera`), and the math of the dotted
// background. The canvas attaches itself to the control; without a canvas every call is a no-op.

/** Screen px of the canvas = world px × `zoom` + (`x`, `y`). */
export type CanvasCamera = { x: number; y: number; zoom: number }

/** A rectangle in world px (artboards side by side from x = 0, their tops at y = 0). */
export type CanvasWorldRect = { x: number; y: number; width: number; height: number }

export type CanvasCameraAnimation = {
  /** Screen px kept free around the rectangle. Default 48. */
  padding?: number
  /** Milliseconds; 0 jumps. Default 300 (0 with `prefers-reduced-motion`). */
  duration?: number
  /** Highest zoom it may reach. Default 1. */
  maxZoom?: number
}

/** What the canvas does for the control (screen points in canvas px). */
export type CanvasCameraDriver = {
  get: () => CanvasCamera
  set: (camera: CanvasCamera) => void
  /** Moves the view without taking it from the fit (default: `set`). */
  panBy?: (dx: number, dy: number) => void
  zoomAt: (ratio: number, at?: { x: number; y: number }) => void
  fit: () => void
  pin: () => void
  focusArtboard: (artboardId: string) => void
  artboardRect: (artboardId: string) => CanvasWorldRect | undefined
  size: () => { width: number; height: number }
  /** The canvas viewport, to turn client px into canvas px. */
  element: () => HTMLElement | null
}

const drivers = new WeakMap<CanvasCameraControl, CanvasCameraDriver>()
const listeners = new WeakMap<CanvasCameraControl, Set<(camera: CanvasCamera) => void>>()
const animations = new WeakMap<CanvasCameraControl, number>()

/**
 * The camera of the canvas that shows an editor's artboards. Points passed in are client px
 * (`event.clientX`); rectangles are world px. `set`, `zoomAt` and `animateTo` take it from the
 * zoom to fit until `fit()`, as the person's own moves do; `pin`, `panBy` and `focusArtboard`
 * keep refitting it (with their move) when the canvas changes size, until the person moves it.
 */
export type CanvasCameraControl = {
  /** The camera now; `undefined` with no canvas mounted. */
  get: () => CanvasCamera | undefined
  /** Called on every camera change (pan, zoom, fit); returns the unsubscribe function. */
  subscribe: (listener: (camera: CanvasCamera) => void) => () => void
  set: (camera: CanvasCamera) => void
  panBy: (dx: number, dy: number) => void
  /** Zooms by `ratio` around a client point (default: the middle of the canvas, at the top). */
  zoomAt: (ratio: number, at?: { clientX: number; clientY: number }) => void
  /** Back to zoom to fit (follows the canvas size and new artboards again). */
  fit: () => void
  /**
   * Keeps the artboards where they are: adding artboards no longer refits the camera; a resize
   * still fits the same ones, until the person moves it.
   */
  pin: () => void
  /** Fits an artboard's width at the top (the double click on its name). */
  focusArtboard: (artboardId: string) => void
  /** Moves the camera so a world rectangle fills the canvas, animated. */
  animateTo: (rect: CanvasWorldRect, options?: CanvasCameraAnimation) => void
  /** Where an artboard is, in world px. */
  artboardRect: (artboardId: string) => CanvasWorldRect | undefined
  /** World px to client px, with the camera now. */
  toClient: (point: { x: number; y: number }) => { x: number; y: number } | undefined
}

export function createCameraControl(): CanvasCameraControl {
  const control: CanvasCameraControl = {
    get: () => drivers.get(control)?.get(),
    subscribe: (listener) => {
      const set = listeners.get(control) ?? new Set()
      listeners.set(control, set)
      set.add(listener)
      return () => {
        set.delete(listener)
      }
    },
    set: (camera) => {
      stop(control)
      drivers.get(control)?.set(camera)
    },
    panBy: (dx, dy) => {
      const driver = drivers.get(control)
      if (!driver) return
      stop(control)
      if (driver.panBy) return driver.panBy(dx, dy)
      const camera = driver.get()
      driver.set({ ...camera, x: camera.x + dx, y: camera.y + dy })
    },
    zoomAt: (ratio, at) => {
      const driver = drivers.get(control)
      if (!driver || !(ratio > 0)) return
      stop(control)
      const box = driver.element()?.getBoundingClientRect()
      driver.zoomAt(
        ratio,
        at && box ? { x: at.clientX - box.left, y: at.clientY - box.top } : undefined,
      )
    },
    fit: () => {
      stop(control)
      drivers.get(control)?.fit()
    },
    pin: () => drivers.get(control)?.pin(),
    focusArtboard: (artboardId) => {
      stop(control)
      drivers.get(control)?.focusArtboard(artboardId)
    },
    animateTo: (rect, options = {}) => {
      const driver = drivers.get(control)
      if (!driver) return
      stop(control)
      const target = cameraToShow(rect, driver.size(), options)
      const reduced =
        typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
      const duration = options.duration ?? (reduced ? 0 : 300)
      const from = driver.get()
      if (!(duration > 0) || typeof requestAnimationFrame !== 'function') {
        driver.set(target)
        return
      }
      const start = performance.now()
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / duration)
        driver.set(interpolateCamera(from, target, easeOut(t)))
        if (t < 1) animations.set(control, requestAnimationFrame(step))
        else animations.delete(control)
      }
      animations.set(control, requestAnimationFrame(step))
    },
    artboardRect: (artboardId) => drivers.get(control)?.artboardRect(artboardId),
    toClient: (point) => {
      const driver = drivers.get(control)
      const box = driver?.element()?.getBoundingClientRect()
      if (!driver || !box) return undefined
      const camera = driver.get()
      return {
        x: box.left + camera.x + point.x * camera.zoom,
        y: box.top + camera.y + point.y * camera.zoom,
      }
    },
  }
  return control
}

function stop(control: CanvasCameraControl) {
  const frame = animations.get(control)
  if (frame !== undefined) cancelAnimationFrame(frame)
  animations.delete(control)
}

/** The canvas attaches itself while mounted; returns the detach function. */
export function attachCamera(control: CanvasCameraControl, driver: CanvasCameraDriver) {
  drivers.set(control, driver)
  return () => {
    if (drivers.get(control) === driver) drivers.delete(control)
    stop(control)
  }
}

export function emitCamera(control: CanvasCameraControl, camera: CanvasCamera) {
  for (const listener of listeners.get(control) ?? []) listener(camera)
}

const easeOut = (t: number) => 1 - (1 - t) ** 3

/** Between two cameras; the zoom moves geometrically so the motion looks even. */
export function interpolateCamera(from: CanvasCamera, to: CanvasCamera, t: number): CanvasCamera {
  const zoom = from.zoom * (to.zoom / from.zoom) ** t
  return { zoom, x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

/** The camera that fits a world rectangle in a canvas of `size`, centered. */
export function cameraToShow(
  rect: CanvasWorldRect,
  size: { width: number; height: number },
  { padding = 48, maxZoom = 1 }: CanvasCameraAnimation = {},
): CanvasCamera {
  const width = Math.max(1, size.width - padding * 2)
  const height = Math.max(1, size.height - padding * 2)
  const zoom = Math.max(
    0.05,
    Math.min(maxZoom, width / Math.max(1, rect.width), height / Math.max(1, rect.height)),
  )
  return {
    zoom,
    x: size.width / 2 - (rect.x + rect.width / 2) * zoom,
    y: size.height / 2 - (rect.y + rect.height / 2) * zoom,
  }
}

/** World px between dots. */
export const DOT_GAP = 16
/** Below this many screen px apart, every other row and column of dots is left out. */
const MIN_SCREEN_GAP = 10

/** The dotted background's tile size and offset for a camera. */
export function dotTile(camera: CanvasCamera): { size: number; x: number; y: number } {
  let size = DOT_GAP * camera.zoom
  while (size < MIN_SCREEN_GAP) size *= 2
  return { size, x: camera.x % size, y: camera.y % size }
}
