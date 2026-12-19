import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Draft } from './activity.js'
import { sse } from './activity-hub.js'
import {
  DRAFT_HTML_LIMIT,
  DRAFT_IDLE_MS,
  DRAFT_LIMIT,
  DRAFT_PUSH_MS,
  DraftTracker as Drafts,
} from './draft-tracker.js'

// Editors draw the artboards an agent is still writing from these messages: they must come at a
// bounded rate, end with the created ids or a reason, and never pile up or grow without bound.

const START = { call: 'call_1', project: 'aaaaaaaaaaaa', session: 's1' }

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

function setup() {
  const sent: Draft[] = []
  return { sent, drafts: new Drafts((draft) => sent.push(draft)) }
}

describe('drafts', () => {
  it('sends the state at once on start, then at most every push interval while input streams', () => {
    const { sent, drafts } = setup()
    const owner = Symbol()
    expect(drafts.start(owner, START)).toBe(true)
    expect(sent.map((d) => [d.state, d.artboards.length])).toEqual([['writing', 0]])
    const input = JSON.stringify({ artboards: [{ name: 'Home', html: '<h1>Hi</h1>' }] })
    for (const char of input) drafts.append(owner, START.call, char)
    expect(sent.length).toBe(1)
    vi.advanceTimersByTime(DRAFT_PUSH_MS)
    expect(sent.length).toBe(2)
    expect(sent[1]?.artboards).toEqual([{ name: 'Home', html: '<h1>Hi</h1>', done: true }])
  })

  it("names the file the artboards go to: the input's, the default, then the tool's", () => {
    const sent: Draft[] = []
    const drafts = new Drafts(
      (draft) => sent.push(draft),
      Date.now,
      (_project, file) => (file ? file.toLowerCase() : 'main'),
    )
    const owner = Symbol()
    drafts.start(owner, START)
    expect(sent.at(-1)?.file).toBe('main')
    drafts.ended(
      owner,
      START.call,
      JSON.stringify({ file: 'Landing', artboards: [{ name: 'A', html: 'a' }] }),
    )
    expect(sent.at(-1)?.file).toBe('landing')
    drafts.created(START.call, ['a'], 'landing-2')
    expect(sent.at(-1)?.file).toBe('landing-2')
  })

  it('belongs to the instance that saw the start first', () => {
    const { sent, drafts } = setup()
    const first = Symbol()
    const second = Symbol()
    expect(drafts.start(first, START)).toBe(true)
    expect(drafts.start(second, START)).toBe(false)
    drafts.ended(second, START.call, '{"artboards":[{"name":"Other","html":""}]}')
    expect(sent.length).toBe(1)
    drafts.ended(first, START.call, '{"artboards":[{"name":"Home","html":"<p>"}]}')
    expect(sent.at(-1)?.artboards[0]?.name).toBe('Home')
  })

  it('takes the ended text over what deltas built, and ends with the created ids', () => {
    const { sent, drafts } = setup()
    const owner = Symbol()
    drafts.start(owner, START)
    drafts.append(owner, START.call, '{"artboards":[{"name":"Ho')
    drafts.ended(
      owner,
      START.call,
      '{"group":"Hero","artboards":[{"name":"A","html":"a"},{"name":"B","html":"b"}]}',
    )
    // Deltas after the end are ignored.
    drafts.append(owner, START.call, 'garbage')
    drafts.called(owner, START.call)
    drafts.created(START.call, ['hero-a', 'hero-b'])
    expect(sent.map((d) => d.state)).toEqual(['writing', 'writing', 'creating', 'created'])
    const last = sent.at(-1)
    expect(last?.group).toBe('Hero')
    expect(last?.ids).toEqual(['hero-a', 'hero-b'])
    expect(drafts.has(START.call)).toBe(false)
    // A later success of the same call sends nothing more.
    drafts.succeeded(START.call)
    expect(sent.length).toBe(4)
  })

  it('fails the calls of a turn that ended, and of a call silent for too long', () => {
    const { sent, drafts } = setup()
    const owner = Symbol()
    drafts.start(owner, START)
    drafts.start(owner, { ...START, call: 'call_2', session: 's2' })
    drafts.turnEnded('s1', true)
    expect([sent.at(-1)?.call, sent.at(-1)?.state, sent.at(-1)?.reason]).toEqual([
      'call_1',
      'failed',
      'interrupted',
    ])
    vi.advanceTimersByTime(DRAFT_IDLE_MS)
    expect([sent.at(-1)?.call, sent.at(-1)?.reason]).toEqual(['call_2', 'timeout'])
    expect(drafts.of(START.project)).toEqual([])
  })

  it('bounds the calls kept and the html sent', () => {
    const { sent, drafts } = setup()
    const owner = Symbol()
    for (let i = 0; i <= DRAFT_LIMIT; i++) drafts.start(owner, { ...START, call: `c${i}` })
    expect(drafts.has('c0')).toBe(false)
    expect(drafts.of(START.project).length).toBe(DRAFT_LIMIT)
    const html = 'x'.repeat(DRAFT_HTML_LIMIT + 10)
    drafts.ended(owner, 'c1', JSON.stringify({ artboards: [{ name: 'Big', html }] }))
    const big = sent.at(-1)
    expect(big?.truncated).toBe(true)
    expect(big?.artboards[0]?.html.length).toBe(DRAFT_HTML_LIMIT)
    expect(big?.artboards[0]?.done).toBe(false)
  })

  it('streams as a draft server-sent event', () => {
    const { sent, drafts } = setup()
    drafts.start(Symbol(), START)
    const draft = sent[0] as Draft
    expect(sse({ type: 'draft', draft })).toBe(`event: draft\ndata: ${JSON.stringify(draft)}\n\n`)
  })
})
