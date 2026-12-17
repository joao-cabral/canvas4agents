import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { LiveClientMessage, LiveServerMessage } from '../../agent/live.js'
import { contentVersion } from '../../agent/version.js'
import type { CanvasEditor } from '../editor/use-canvas-editor.js'
import { useAgentSession } from './use-agent-session.js'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

class FakeSocket {
  static last: FakeSocket | undefined
  readyState = 0
  sent: LiveClientMessage[] = []
  listeners: Record<string, ((event: { data: unknown }) => void)[]> = {}
  constructor(readonly url: string) {
    FakeSocket.last = this
  }
  addEventListener(type: string, listener: (event: { data: unknown }) => void) {
    this.listeners[type] = [...(this.listeners[type] ?? []), listener]
  }
  send(data: string) {
    this.sent.push(JSON.parse(data))
  }
  close() {
    this.readyState = 3
  }
  emit(type: string, data?: unknown) {
    if (type === 'open') this.readyState = 1
    for (const listener of this.listeners[type] ?? []) listener({ data })
  }
  receive(message: LiveServerMessage) {
    this.emit('message', JSON.stringify(message))
  }
}

const original = globalThis.WebSocket
let root: Root
let container: HTMLDivElement
let html: string
let replaced: string[]

function fakeEditor(): CanvasEditor {
  return {
    artboards: [{ id: 'a', name: 'Landing', html }],
    revision: replaced.length,
    htmlOf: () => html,
    settle: async () => html,
    replace: (_id: string, next: string) => {
      replaced.push(next)
      html = next
      return true
    },
    handles: { current: new Map() },
    selectArtboard: () => undefined,
    setSelection: () => undefined,
    send: async () => undefined,
  } as unknown as CanvasEditor
}

function Probe() {
  useAgentSession({ editor: fakeEditor(), url: 'ws://test' })
  return null
}

const flush = () => act(async () => await new Promise((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  ;(globalThis as { WebSocket?: unknown }).WebSocket = FakeSocket
  html = '<body><h1>Hand</h1><p>Lead</p></body>'
  replaced = []
  container = document.createElement('div')
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  ;(globalThis as { WebSocket?: unknown }).WebSocket = original
})

describe('useAgentSession', () => {
  test('publishes the artboards and applies only writes based on the current version', async () => {
    act(() => root.render(<Probe />))
    const socket = FakeSocket.last as FakeSocket
    expect(socket.url).toBe('ws://test')
    act(() => socket.emit('open'))
    expect(socket.sent[0]).toMatchObject({
      type: 'hello',
      documents: [{ id: 'a', name: 'Landing', version: contentVersion(html), editedBy: 'human' }],
      capabilities: { capture: true, comments: false },
    })

    const next = '<body><h1>Agent</h1><p>Lead</p></body>'
    socket.receive({ type: 'write', requestId: 1, id: 'a', html: next, baseVersion: 'stale' })
    await flush()
    expect(replaced).toEqual([])
    expect(socket.sent.find((message) => message.type === 'reply')).toMatchObject({
      requestId: 1,
      ok: false,
      error: 'conflict',
      current: { version: contentVersion(html) },
    })

    socket.receive({
      type: 'write',
      requestId: 2,
      id: 'a',
      html: next,
      baseVersion: contentVersion(html),
    })
    await flush()
    expect(replaced).toEqual([next])
    const replies = socket.sent.filter((message) => message.type === 'reply')
    expect(replies[1]).toMatchObject({ requestId: 2, ok: true, version: contentVersion(next) })
    const published = socket.sent.filter((message) => message.type === 'documents').at(-1)
    expect(published).toMatchObject({ documents: [{ html: next, editedBy: 'agent' }] })
  })
})
