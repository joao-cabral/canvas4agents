import type { AgentEvent } from 'canvas4agents/agent'
import type { CanvasComment } from 'canvas4agents/react'
import { describe, expect, test } from 'vitest'
import {
  assistantSettled,
  mergeComments,
  SETTLE_GIVE_UP_MS,
  SETTLE_QUIET_MS,
} from './comments-sync.js'

// The agent replies to a comment on disk when no live editor shows the file: the Studio must show
// the reply without losing what the person did meanwhile, and stop saying "working on it" when the
// agent is done.

const sent = Date.parse('2026-12-19T10:00:00Z')
const comment = (overrides: Partial<CanvasComment> = {}): CanvasComment => ({
  id: 'c1',
  artboardId: 'home',
  path: '0.1',
  target: { tag: 'h1', label: 'Heading', text: 'Hi' },
  resolvedAt: null,
  body: 'Make it bigger',
  authorName: 'Ana',
  createdAt: new Date(sent).toISOString(),
  sentToAssistant: true,
  ...overrides,
})
const reply = {
  id: 'r1',
  author: 'assistant' as const,
  authorName: null,
  body: 'Done: 64px now.',
  createdAt: new Date(sent + 30_000).toISOString(),
}

describe('mergeComments', () => {
  test("adds the agent's reply the page lacks", () => {
    const merged = mergeComments([comment()], [comment({ replies: [reply] })], new Set(['c1']))
    expect(merged?.[0]?.replies).toEqual([reply])
  })

  test('keeps the page changes and a comment it deleted stays deleted', () => {
    const local = [comment({ body: 'Edited here', resolvedAt: '2026-12-19T10:01:00Z' })]
    const saved = [comment({ replies: [reply] }), comment({ id: 'gone' })]
    const merged = mergeComments(local, saved, new Set(['c1', 'gone']))
    expect(merged?.map((entry) => entry.id)).toEqual(['c1'])
    expect(merged?.[0]?.body).toBe('Edited here')
    expect(merged?.[0]?.resolvedAt).toBe('2026-12-19T10:01:00Z')
    expect(merged?.[0]?.replies).toEqual([reply])
  })

  test('adds a comment another page made, and changes nothing when nothing is new', () => {
    const other = comment({ id: 'c2' })
    expect(
      mergeComments([comment()], [comment(), other], new Set(['c1']))?.map((c) => c.id),
    ).toEqual(['c1', 'c2'])
    expect(mergeComments([comment()], [comment()], new Set(['c1']))).toBeUndefined()
  })
})

const event = (id: number, at: number, phase: 'start' | 'end'): AgentEvent => ({
  id,
  project: 'p',
  action: 'edit',
  label: 'Editing',
  at,
  phase,
})
const idle = { busy: false, canStop: false }

describe('assistantSettled', () => {
  test('a reply ends the wait by itself (nothing to settle)', () => {
    expect(
      assistantSettled(comment({ replies: [reply] }), { status: idle, events: [] }, sent + 1e9),
    ).toBe(false)
  })

  test('working while the agent is busy or acted a moment ago', () => {
    const events = [event(1, sent + 1000, 'start'), event(2, sent + 5000, 'end')]
    expect(
      assistantSettled(comment(), { status: { busy: true, canStop: true }, events }, sent + 1e6),
    ).toBe(false)
    expect(assistantSettled(comment(), { status: idle, events }, sent + 6000)).toBe(false)
  })

  test('settled once the agent edited after the request and went quiet', () => {
    const events = [event(1, sent + 1000, 'start'), event(2, sent + 5000, 'end')]
    expect(
      assistantSettled(comment(), { status: idle, events }, sent + 5000 + SETTLE_QUIET_MS),
    ).toBe(true)
  })

  test('events before the request do not count; with none it gives up late', () => {
    const events = [event(1, sent - 9000, 'start'), event(2, sent - 5000, 'end')]
    expect(assistantSettled(comment(), { status: idle, events }, sent + SETTLE_QUIET_MS)).toBe(
      false,
    )
    expect(assistantSettled(comment(), { status: idle, events }, sent + SETTLE_GIVE_UP_MS)).toBe(
      true,
    )
  })
})
