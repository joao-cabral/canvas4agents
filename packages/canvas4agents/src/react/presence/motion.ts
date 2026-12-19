// The timing and motion math of the agent's cursor (AgentPresenceLayer). No DOM here.
import type { AgentEvent, AgentStatus } from '../../agent/activity.js'

export type Point = { x: number; y: number }
export type Rect = { x: number; y: number; width: number; height: number }

/** Where a new cursor comes from, relative to its first target, in screen px. */
export const ENTER_OFFSET: Point = { x: 44, y: 36 }
export const FADE_MS = 200
export const PULSE_MS = 360
export const RING_MS = 700
/** With reduced motion: no path, only a short static highlight. */
export const STILL_RING_MS = 600
/** The cursor fades out this long after the last event. */
export const HIDE_AFTER_MS = 3500
/** Without a reported turn, the glow stays on this long after the last event. */
export const RECENT_MS = 4000
/** The camera follows the cursor only when the user has not touched the canvas for this long. */
export const USER_IDLE_MS = 1500
export const PAN_MAX_MS = 500
/** Events waiting for the cursor beyond this many are dropped, oldest first. */
export const QUEUE_LIMIT = 6
/**
 * After a message was sent (`submittedAt`), the glow is on this long unless a status comes first:
 * a turn that never uses the canvas reports none.
 */
export const SUBMITTED_MS = 20_000

/** A new artboard that appears at the cursor. */
export function placesArtboard(event: AgentEvent): boolean {
  return (
    event.action === 'create' &&
    event.phase === 'end' &&
    event.ok === true &&
    Boolean(event.artboard)
  )
}

/** An edit landed: the cursor clicks and the target gets a ring. */
export function lands(event: AgentEvent): boolean {
  return (
    event.phase === 'end' &&
    event.ok === true &&
    (event.action === 'edit' || event.action === 'create')
  )
}

/**
 * Adds an event for the cursor. Past `limit` the oldest waiting events are dropped, except
 * placements of new artboards, which must still happen.
 */
export function enqueueEvent(
  queue: readonly AgentEvent[],
  event: AgentEvent,
  limit = QUEUE_LIMIT,
): AgentEvent[] {
  const next = [...queue, event]
  while (next.length > limit) {
    const index = next.findIndex((entry) => !placesArtboard(entry))
    if (index < 0 || index === next.length - 1) break
    next.splice(index, 1)
  }
  return next
}

/**
 * Whether the glow is on: during the agent's turn once a status was reported (`turns`), else
 * shortly after any event, and for a while after a message was sent (`submittedAt`, until a
 * status newer than it).
 */
export function glowing(
  status: AgentStatus | undefined,
  lastEventAt: number,
  now: number,
  turns = false,
  submittedAt?: number,
): boolean {
  if (status?.busy) return true
  if (submittedAt !== undefined && now - submittedAt < SUBMITTED_MS) return true
  return !turns && now - lastEventAt < RECENT_MS
}

/** Where the cursor points inside a target: about 60% across and 55% down. */
export function anchorOf(rect: Rect): Point {
  return { x: rect.x + rect.width * 0.6, y: rect.y + rect.height * 0.55 }
}

/** Glide time for a distance in screen px: 180 ms + 0.9 ms/px, between 280 and 900 ms. */
export function glideDuration(distance: number): number {
  return Math.min(900, Math.max(280, 180 + 0.9 * distance))
}

/** How far the path bows out of the straight line: 12% of the distance, at most 56 px. */
export function glideBend(distance: number): number {
  return Math.min(56, distance * 0.12)
}

export function easeInOut(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return clamped < 0.5 ? 4 * clamped ** 3 : 1 - (-2 * clamped + 2) ** 3 / 2
}

/**
 * A point at `t` (0..1) on a gentle curve from `from` to `to` that bows `bend` px to the left of
 * the direction of travel at its middle (a quadratic curve whose control point is twice as far).
 */
export function curvePoint(from: Point, to: Point, t: number, bend: number): Point {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const length = Math.hypot(dx, dy)
  if (!length) return { ...to }
  const control = {
    x: (from.x + to.x) / 2 + (dy / length) * bend * 2,
    y: (from.y + to.y) / 2 - (dx / length) * bend * 2,
  }
  const u = 1 - t
  return {
    x: u * u * from.x + 2 * u * t * control.x + t * t * to.x,
    y: u * u * from.y + 2 * u * t * control.y + t * t * to.y,
  }
}

/**
 * How far the view must move (screen px) to center a point that lies outside the visible area,
 * inset by `margin`; undefined while it is visible. The camera moves by the opposite.
 */
export function panToShow(
  point: Point,
  size: { width: number; height: number },
  margin = 48,
): Point | undefined {
  const inside =
    point.x >= margin &&
    point.y >= margin &&
    point.x <= size.width - margin &&
    point.y <= size.height - margin
  if (inside) return undefined
  return { x: point.x - size.width / 2, y: point.y - size.height / 2 }
}
