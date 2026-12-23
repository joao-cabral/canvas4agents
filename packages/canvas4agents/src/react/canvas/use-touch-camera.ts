import { type RefObject, useEffect, useState } from 'react'
import { isOverlayEvent } from '../popover.js'
import type { CanvasCamera } from './camera.js'

/** A finger that moved less than this (px) and lifted soon is a tap. */
const TAP_SLOP = 10
const TAP_MS = 700
const COARSE = '(pointer: coarse)'

type Point = { x: number; y: number }
type Fingers = Point & { distance: number }

/**
 * The camera after the fingers went from one place to another (px of the canvas): what was under
 * them stays under them, whether they slide, spread or both.
 */
export function pinchCamera(
  camera: CanvasCamera,
  from: Fingers,
  to: Fingers,
  clamp: (zoom: number) => number,
): CanvasCamera {
  const zoom =
    from.distance && to.distance ? clamp((camera.zoom * to.distance) / from.distance) : camera.zoom
  const ratio = zoom / camera.zoom
  return {
    zoom,
    x: to.x - (from.x - camera.x) * ratio,
    y: to.y - (from.y - camera.y) * ratio,
  }
}

/** The device's main pointer is a finger. */
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(false)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return
    const query = matchMedia(COARSE)
    const update = () => setCoarse(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  return coarse
}

/**
 * Fingers on a canvas that is only looked at and commented on: one moves it, two zoom it where
 * they are, and a tap goes to the artboard. The iframes would keep the touches to themselves (and
 * the browser would zoom the whole page), and a still that wakes under a finger would end its
 * gesture, so while this is on neither takes any (`styles.css`).
 */
export function useTouchCamera({
  enabled,
  element: elementRef,
  get,
  set,
  clamp,
  onTap,
}: {
  enabled: boolean
  element: RefObject<HTMLElement | null>
  get: () => CanvasCamera
  set: (camera: CanvasCamera) => void
  clamp: (zoom: number) => number
  /** A tap on an artboard, in px of the window. */
  onTap: (artboardId: string, page: Element, at: Point) => void
}): { on: boolean; touching: boolean } {
  const coarse = useCoarsePointer()
  const on = enabled && coarse
  const [touching, setTouching] = useState(false)
  useEffect(() => {
    const element = elementRef.current
    if (!on || !element) return
    // Every move counts from where the fingers landed: the moves of one frame come before the
    // canvas draws any of them, and adding them up would lose some.
    let landed: { camera: CanvasCamera; fingers: Fingers } | undefined
    let camera: CanvasCamera | undefined
    let tap: (Point & { at: number }) | undefined

    const read = (event: TouchEvent): Fingers | undefined => {
      const [a, b] = event.targetTouches.length > 1 ? event.targetTouches : event.touches
      if (!a) return undefined
      const box = element.getBoundingClientRect()
      const other = b ?? a
      return {
        x: (a.clientX + other.clientX) / 2 - box.left,
        y: (a.clientY + other.clientY) / 2 - box.top,
        distance: b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0,
      }
    }
    const land = (event: TouchEvent) => {
      const fingers = read(event)
      camera = fingers && (camera ?? get())
      landed = fingers && camera ? { camera, fingers } : undefined
    }
    const start = (event: TouchEvent) => {
      if (isOverlayEvent(event)) return
      const touch = event.touches[0]
      tap =
        event.touches.length === 1 && touch
          ? { x: touch.clientX, y: touch.clientY, at: event.timeStamp }
          : undefined
      land(event)
    }
    const move = (event: TouchEvent) => {
      const touch = event.touches[0]
      if (!landed || !touch) return
      if (event.cancelable) event.preventDefault()
      if (tap) {
        if (Math.hypot(touch.clientX - tap.x, touch.clientY - tap.y) < TAP_SLOP) return
        tap = undefined
      }
      const to = read(event)
      if (!to) return
      setTouching(true)
      camera = pinchCamera(landed.camera, landed.fingers, to, clamp)
      set(camera)
    }
    const end = (event: TouchEvent) => {
      if (!landed) return
      // A finger lifted: the other goes on from where it is, without a jump.
      land(event)
      if (landed) return
      setTouching(false)
      const tapped = tap
      tap = undefined
      if (event.type !== 'touchend' || !tapped || event.timeStamp - tapped.at > TAP_MS) return
      const target = event.target instanceof Element ? event.target : null
      const page = target?.closest('button') ? null : target?.closest('.c4a-artboard-page')
      const artboardId = page?.closest('[data-artboard-id]')?.getAttribute('data-artboard-id')
      if (!page || !artboardId) return
      // The mouse events the browser would make up next have nothing to do here.
      if (event.cancelable) event.preventDefault()
      onTap(artboardId, page, tapped)
    }
    const options = { passive: false }
    element.addEventListener('touchstart', start, options)
    element.addEventListener('touchmove', move, options)
    element.addEventListener('touchend', end, options)
    element.addEventListener('touchcancel', end, options)
    return () => {
      element.removeEventListener('touchstart', start)
      element.removeEventListener('touchmove', move)
      element.removeEventListener('touchend', end)
      element.removeEventListener('touchcancel', end)
      setTouching(false)
    }
  }, [on, elementRef, get, set, clamp, onTap])
  return { on, touching }
}
