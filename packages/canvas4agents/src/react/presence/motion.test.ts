import { describe, expect, test } from 'vitest'
import type { AgentEvent } from '../../agent/activity.js'
import {
  anchorOf,
  curvePoint,
  enqueueEvent,
  glideBend,
  glideDuration,
  glowing,
  panToShow,
  RECENT_MS,
  SUBMITTED_MS,
} from './motion.js'

// The cursor is how people see where the agent works: it must glide at a readable pace, land
// inside its target, move the view only when the target is off screen, never drop the placement
// of a new artboard under a burst of events, and the glow must say whether a turn is running.

const at = (id: number, patch: Partial<AgentEvent> = {}): AgentEvent => ({
  id,
  project: 'p',
  action: 'read',
  label: `event ${id}`,
  at: 0,
  phase: 'start',
  ...patch,
})

describe('agent cursor motion', () => {
  test('glides longer for longer distances, within 280 to 900 ms', () => {
    expect(glideDuration(10)).toBe(280)
    expect(glideDuration(500)).toBe(630)
    expect(glideDuration(5000)).toBe(900)
  })

  test('follows a slight curve that starts and ends on the points', () => {
    const from = { x: 0, y: 0 }
    const to = { x: 400, y: 0 }
    expect(curvePoint(from, to, 0, 40)).toEqual(from)
    expect(curvePoint(from, to, 1, 40)).toEqual(to)
    const middle = curvePoint(from, to, 0.5, glideBend(400))
    expect(middle.x).toBe(200)
    expect(Math.abs(middle.y)).toBe(48)
    expect(glideBend(2000)).toBe(56)
  })

  test('points inside the target, right of and below its middle', () => {
    expect(anchorOf({ x: 100, y: 200, width: 100, height: 40 })).toEqual({ x: 160, y: 222 })
  })

  test('pans only to reach a point outside the view, by the least that brings it in', () => {
    const size = { width: 800, height: 600 }
    expect(panToShow({ x: 400, y: 300 }, size)).toBeUndefined()
    expect(panToShow({ x: 1400, y: 300 }, size)).toEqual({ x: 648, y: 0 })
    expect(panToShow({ x: 20, y: -100 }, size)).toEqual({ x: -28, y: -148 })
  })
})

describe('agent events', () => {
  test('drop the oldest waiting events past the limit, keeping new artboards to place', () => {
    const placed = at(1, { action: 'create', phase: 'end', ok: true, artboard: 'a' })
    let queue: AgentEvent[] = []
    for (const event of [placed, at(2), at(3), at(4)]) queue = enqueueEvent(queue, event, 2)
    expect(queue.map((event) => event.id)).toEqual([1, 4])
  })

  test('keep the glow on during the turn, or briefly after an event without turns', () => {
    expect(glowing({ busy: true, canStop: false }, 0, 60_000)).toBe(true)
    expect(glowing(undefined, 1000, 1000 + RECENT_MS - 1)).toBe(true)
    expect(glowing({ busy: false, canStop: false }, 1000, 1000 + RECENT_MS)).toBe(false)
    // Once turns are reported, the end of the turn turns it off at once.
    expect(glowing({ busy: false, canStop: false }, 1000, 1001, true)).toBe(false)
  })

  test('keep the glow on for a while after a message was sent, before a status', () => {
    expect(glowing({ busy: false, canStop: false }, 0, 5000, true, 1000)).toBe(true)
    expect(glowing({ busy: false, canStop: false }, 0, 1000 + SUBMITTED_MS, true, 1000)).toBe(false)
  })
})
