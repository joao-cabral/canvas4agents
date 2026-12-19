import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { ActivityMessage, ActivityState } from '../../agent/activity.js'
import { useActivityState, useActivityStream } from './use-activity-stream.js'

// Hosts feed the presence layer from a stream or from their own messages; either way the state
// must reduce the same (an event replayed after a reconnect counted once), and a stream must be
// closed when the editor leaves, or connections pile up on the server.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

class FakeSource extends EventTarget {
  static last: FakeSource | undefined
  closed = false
  constructor(readonly url: string) {
    super()
    FakeSource.last = this
  }
  close() {
    this.closed = true
  }
  emit(type: string, data: unknown) {
    this.dispatchEvent(
      new MessageEvent(type, { data: typeof data === 'string' ? data : JSON.stringify(data) }),
    )
  }
}

let root: Root
let container: HTMLDivElement
let state: ActivityState
let dispatch: (message: ActivityMessage) => void
const original = globalThis.EventSource

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  globalThis.EventSource = FakeSource as unknown as typeof EventSource
  FakeSource.last = undefined
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  globalThis.EventSource = original
})

const EVENT = { id: 1, action: 'edit', label: 'Editing the button', phase: 'start' } as const

function StateHarness() {
  ;[state, dispatch] = useActivityState()
  return null
}

function StreamHarness({ url }: { url?: string }) {
  state = useActivityStream(url)
  return null
}

describe('useActivityState', () => {
  test('reduces the messages it is given', () => {
    act(() => root.render(<StateHarness />))
    const event = { ...EVENT, project: 'p', at: 1 }
    act(() => dispatch({ type: 'agent', event }))
    act(() => dispatch({ type: 'agent', event }))
    act(() => dispatch({ type: 'status', status: { busy: true, canStop: false } }))
    expect(state.events.map((entry) => entry.id)).toEqual([1])
    expect(state.status).toEqual({ busy: true, canStop: false })
  })
})

describe('useActivityStream', () => {
  test('reads the stream and closes it on unmount', () => {
    act(() => root.render(<StreamHarness url="/activity" />))
    const source = FakeSource.last
    expect(source?.url).toBe('/activity')
    act(() => {
      source?.emit('agent', EVENT)
      source?.emit('status', { busy: true, canStop: true })
      source?.emit('draft', { call: 'c', state: 'writing', artboards: [] })
      source?.emit('agent', 'not json{')
    })
    expect(state.events.map((event) => event.label)).toEqual(['Editing the button'])
    expect(state.status).toEqual({ busy: true, canStop: true })
    expect(state.drafts.map((draft) => draft.call)).toEqual(['c'])
    act(() => root.render(<StreamHarness />))
    expect(source?.closed).toBe(true)
    expect(state.events).toEqual([])
  })
})
