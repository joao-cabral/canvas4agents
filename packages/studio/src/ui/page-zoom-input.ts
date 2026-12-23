// The Studio's side of the page zoom shell (page-zoom-shell.ts): it connects to the shell, turns
// each page zoom step the shell undid into a canvas zoom by the same ratio (the Studio listens,
// `onPageZoomStep`), and sends every pinch and ctrl/meta wheel to the canvas wherever the pointer
// is, so none zooms the page.
import { type PageZoomStep, wheelDeltaFor } from './page-zoom-levels.js'
import {
  isPageZoomFrame,
  PAGE_ZOOM_MESSAGE_KEY,
  type PageZoomFrameMessage,
} from './page-zoom-shell.js'

/** The event the Studio's window gets for each page zoom step (`detail`: the step). */
export const PAGE_ZOOM_STEP_EVENT = 'c4a:page-zoom'
/** The event the Studio's window gets when the page zoom the shell undoes changes (`detail`). */
export const PAGE_ZOOM_CHANGE_EVENT = 'c4a:page-zoom-change'

type Point = { x: number; y: number }

let pointer: Point | undefined
let zoomNow = 1

function viewport(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.c4a-viewport')
}

function inside(point: Point, rect: DOMRect) {
  return (
    point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom
  )
}

/** The page zoom the shell undoes (1 outside a shell). */
export function pageZoomNow(): number {
  return zoomNow
}

/**
 * Where the pointer is on the canvas, as far as this page knows: over an artboard (a frame of its
 * own, whose moves this page never sees) the center of the element it hovers, else the last move
 * on the page.
 */
function pointerOn(rect: DOMRect): Point | undefined {
  const hover = document.querySelector('.c4a-outline-hover')?.getBoundingClientRect()
  if (hover && hover.width > 0 && hover.height > 0) {
    const point = { x: hover.left + hover.width / 2, y: hover.top + hover.height / 2 }
    if (inside(point, rect)) return point
  }
  return pointer && inside(pointer, rect) ? pointer : undefined
}

/**
 * Zooms the canvas by `ratio` around `at` (client px), else the pointer on it, else its center: a
 * ctrl wheel on `.c4a-viewport`, as a pinch would.
 */
export function zoomCanvasBy(ratio: number, at?: Point): void {
  const element = viewport()
  if (!element || !(ratio > 0)) return
  const rect = element.getBoundingClientRect()
  const point = at ??
    pointerOn(rect) ?? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  element.dispatchEvent(
    new WheelEvent('wheel', {
      deltaY: wheelDeltaFor(ratio),
      deltaMode: 0,
      ctrlKey: true,
      clientX: point.x,
      clientY: point.y,
      bubbles: true,
      cancelable: true,
    }),
  )
}

/** Calls `handler` with each page zoom step the shell undid; returns the unsubscribe function. */
export function onPageZoomStep(handler: (step: PageZoomStep) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const listener = (event: Event) => handler((event as CustomEvent<PageZoomStep>).detail)
  window.addEventListener(PAGE_ZOOM_STEP_EVENT, listener)
  return () => window.removeEventListener(PAGE_ZOOM_STEP_EVENT, listener)
}

/** Calls `handler` with the page zoom each time it changes; returns the unsubscribe function. */
export function onPageZoomChange(handler: (zoom: number) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const listener = (event: Event) => handler((event as CustomEvent<number>).detail)
  window.addEventListener(PAGE_ZOOM_CHANGE_EVENT, listener)
  return () => window.removeEventListener(PAGE_ZOOM_CHANGE_EVENT, listener)
}

/**
 * Makes the browser send every frame of this document (the artboards) its zoom again. Chromium may
 * run a sandboxed frame in a process of its own; such a frame gets the page zoom but not the CSS
 * zoom of the shell that undoes it (their product did not change), so its page is laid out for a
 * smaller screen and shows scrollbars. A zoom that changes and comes back before the next paint
 * sends the right one.
 */
export function refreshFrameZoom(root: ParentNode = document): void {
  const frames = [...root.querySelectorAll('iframe')]
  const before = frames.map((frame) => frame.style.getPropertyValue('zoom'))
  for (const frame of frames) frame.style.setProperty('zoom', '1.001')
  for (const frame of frames) frame.getBoundingClientRect()
  for (const [index, frame] of frames.entries()) {
    const zoom = before[index]
    if (zoom) frame.style.setProperty('zoom', zoom)
    else frame.style.removeProperty('zoom')
  }
}

let stop: (() => void) | undefined

/**
 * Starts the Studio's side of the page zoom shell, in the shell's frame (`isPageZoomFrame()`);
 * elsewhere it does nothing. Call it before mounting the Studio. Returns the stop function.
 */
export function startPageZoomInput(): () => void {
  if (stop) return stop
  if (!isPageZoomFrame()) return () => {}
  const cleanups: (() => void)[] = []
  const channel = new MessageChannel()
  channel.port1.onmessage = (event) => {
    const message = event.data as PageZoomFrameMessage | undefined
    if (message?.type === 'zoom') {
      if (message.zoom === zoomNow) return
      zoomNow = message.zoom
      refreshFrameZoom()
      window.dispatchEvent(new CustomEvent(PAGE_ZOOM_CHANGE_EVENT, { detail: zoomNow }))
    } else if (message?.type === 'step') {
      window.dispatchEvent(new CustomEvent(PAGE_ZOOM_STEP_EVENT, { detail: message.step }))
    }
  }
  window.parent.postMessage({ [PAGE_ZOOM_MESSAGE_KEY]: 'connect' }, '*', [channel.port2])
  cleanups.push(() => channel.port1.close())

  // The shell's frame takes this document's color scheme (else it paints an opaque backdrop).
  // It also paints this document's ground, so a sliver the frame leaves (rounding) is not the
  // host's backdrop.
  let scheme = ''
  let ground = ''
  const sendScheme = () => {
    const value = getComputedStyle(document.documentElement).colorScheme || 'normal'
    if (value !== scheme) {
      scheme = value
      channel.port1.postMessage({ type: 'color-scheme', value })
    }
    const paint = document.body ? getComputedStyle(document.body).backgroundColor : ''
    if (paint !== ground) {
      ground = paint
      channel.port1.postMessage({ type: 'background', value: paint })
    }
  }
  sendScheme()
  const observer = new MutationObserver(sendScheme)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style'],
  })
  cleanups.push(() => observer.disconnect())

  const onPointer = (event: PointerEvent) => {
    pointer = { x: event.clientX, y: event.clientY }
  }
  window.addEventListener('pointermove', onPointer, { capture: true, passive: true })
  cleanups.push(() => window.removeEventListener('pointermove', onPointer, { capture: true }))

  // A ctrl/meta wheel (a trackpad pinch arrives as one) over the chrome around the canvas (bars,
  // panels) would zoom the page: it goes to the canvas at the same point instead; over a menu or
  // a dialog it does nothing. Over
  // the canvas the canvas takes it; over an artboard the artboard's bridge forwards it.
  const onWheel = (event: WheelEvent) => {
    if (!event.isTrusted || !(event.ctrlKey || event.metaKey)) return
    const element = viewport()
    if (!element) return
    event.preventDefault()
    const target = event.target instanceof Element ? event.target : null
    // Over a menu or a dialog: neither the page nor the canvas zooms.
    if (target?.closest('[data-c4a-overlay], [role="dialog"], [role="menu"]')) return
    const onCanvas =
      target &&
      element.contains(target) &&
      !target.closest('[data-c4a-overlay], [role="dialog"], [role="menu"]')
    if (onCanvas) return
    event.stopPropagation()
    element.dispatchEvent(
      new WheelEvent('wheel', {
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaMode: event.deltaMode,
        ctrlKey: true,
        clientX: event.clientX,
        clientY: event.clientY,
        bubbles: true,
        cancelable: true,
      }),
    )
  }
  window.addEventListener('wheel', onWheel, { capture: true, passive: false })
  cleanups.push(() => window.removeEventListener('wheel', onWheel, { capture: true }))

  stop = () => {
    for (const cleanup of cleanups) cleanup()
    stop = undefined
    zoomNow = 1
  }
  return stop
}
