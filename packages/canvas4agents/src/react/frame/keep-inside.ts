import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'

/**
 * The visible area of a canvas: the element that clips what passes it. Boxes drawn over the
 * canvas (the selection bubble, labels, pins) measure against it, not the window, so a side panel
 * next to the canvas is an edge too.
 */
export const CANVAS_VIEWPORT_ATTRIBUTE = 'data-c4a-viewport'
const CANVAS_VIEWPORT_SELECTOR = `[${CANVAS_VIEWPORT_ATTRIBUTE}]`
const MARGIN = 8

export function canvasViewportOf(element: Element | null) {
  return element?.closest(CANVAS_VIEWPORT_SELECTOR) ?? null
}

/**
 * Re-renders when the element or the canvas' visible area moves or resizes. The camera moves
 * boxes without rendering them, and a panel opening or the window resizing changes the canvas: no
 * single event covers all of it, so one frame loop checks. It costs two `getBoundingClientRect`
 * per frame, only while `active` (a selection or pins), and only re-renders on a change.
 */
export function useCanvasMotion(element: RefObject<HTMLElement | null>, active: boolean) {
  const [, remeasure] = useState(0)
  useEffect(() => {
    if (!active) return
    let frame = 0
    let last = ''
    const tick = () => {
      const target = element.current
      const viewport = canvasViewportOf(target)
      if (target && viewport) {
        const a = target.getBoundingClientRect()
        const b = viewport.getBoundingClientRect()
        const key = [a.left, a.top, a.width, a.height, b.left, b.right, b.top, b.bottom]
          .map(Math.round)
          .join(',')
        if (key !== last) {
          last = key
          remeasure((value) => value + 1)
        }
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [element, active])
}

/** A rectangle in the element's own px (without the zoom). */
export type LocalArea = { left: number; top: number; right: number; bottom: number }

/**
 * The part of `element` shown in the canvas' visible area, in its own coordinates without the
 * zoom. Pins and the selection label live inside the page and stay in this area.
 */
export function useVisibleArea(element: RefObject<HTMLElement | null>, active: boolean) {
  const [area, setArea] = useState<LocalArea>()
  useLayoutEffect(() => {
    if (!active) return
    const target = element.current
    const viewport = canvasViewportOf(target)
    if (!target || !viewport || !target.offsetWidth) return
    const box = target.getBoundingClientRect()
    const bounds = viewport.getBoundingClientRect()
    const scale = box.width / target.offsetWidth
    const next = {
      left: Math.round((Math.max(bounds.left, box.left) - box.left) / scale),
      top: Math.round((Math.max(bounds.top, box.top) - box.top) / scale),
      right: Math.round((Math.min(bounds.right, box.right) - box.left) / scale),
      bottom: Math.round((Math.min(bounds.bottom, box.bottom) - box.top) / scale),
    }
    setArea((current) =>
      current &&
      current.left === next.left &&
      current.top === next.top &&
      current.right === next.right &&
      current.bottom === next.bottom
        ? current
        : next,
    )
  })
  return area
}

/**
 * Offset (screen px) that keeps the box inside the canvas' visible area, with a margin.
 * Horizontally it pushes inwards; vertically, when the box passes the top, it moves below
 * `anchor` (the selected element) instead of covering it. Measures on every render: callers run
 * {@link useCanvasMotion} to render when the camera or the canvas change.
 */
export function useKeepInside(
  box: RefObject<HTMLElement | null>,
  anchor: RefObject<HTMLElement | null>,
  active: boolean,
  /** Distance from the element when the box moves below it (screen px). */
  gap = MARGIN * 3,
) {
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const current = useRef(offset)
  current.current = offset

  useLayoutEffect(() => {
    if (!active) return
    const element = box.current
    const viewport = canvasViewportOf(element)
    if (!element || !viewport) return
    const bounds = viewport.getBoundingClientRect()
    const placed = element.getBoundingClientRect()
    // A hidden canvas measures 0 and every render would give a new offset: an endless setState.
    if (!bounds.width || !bounds.height || !placed.width || !placed.height) return
    const left = placed.left - current.current.x
    const top = placed.top - current.current.y
    let x = 0
    const maxRight = bounds.right - MARGIN
    const minLeft = bounds.left + MARGIN
    if (left + placed.width > maxRight) x = maxRight - (left + placed.width)
    if (left + x < minLeft) x = minLeft - left
    let y = 0
    if (top < bounds.top + MARGIN) {
      const target = anchor.current?.getBoundingClientRect()
      const below = target ? Math.max(target.bottom, bounds.top) + gap : undefined
      // An element taller than the visible area: below it the box would be far away, so it sticks
      // to the top of the visible area, still over the element.
      y =
        below !== undefined && below + placed.height <= bounds.bottom - MARGIN
          ? below - top
          : bounds.top + MARGIN - top
    }
    if (top + y + placed.height > bounds.bottom - MARGIN) {
      y = Math.min(y, bounds.bottom - MARGIN - placed.height - top)
    }
    x = Math.round(x)
    y = Math.round(y)
    if (x !== current.current.x || y !== current.current.y) setOffset({ x, y })
  })

  return offset
}
