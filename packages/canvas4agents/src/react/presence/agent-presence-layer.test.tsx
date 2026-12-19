import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ActivityMessage, AgentEvent, Draft } from '../../agent/activity.js'
import { ArtboardCanvas } from '../canvas/artboard-canvas.js'
import { useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { AgentPresenceLayer } from './agent-presence-layer.js'
import { useActivityState } from './use-activity-stream.js'

// The layer is how a person sees the agent at work and stops it: the pill must offer Stop while
// a turn can be stopped, work on another file must hand over to the host instead of drawing here,
// and an artboard being written must show where it lands and why it never came.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const copy = createCanvasCopy('en')
const ARTBOARDS = [{ id: 'home', name: 'Home', html: '<h1>Home</h1>' }]

let root: Root
let container: HTMLDivElement
let dispatch: (message: ActivityMessage) => void

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function Harness(props: {
  onStop?: () => void
  onOtherFile?: (file: string, artboard?: string) => void
}) {
  const editor = useCanvasEditor({ artboards: ARTBOARDS, copy })
  const [activity, send] = useActivityState()
  dispatch = send
  return (
    <div style={{ position: 'relative' }}>
      <ArtboardCanvas editor={editor} />
      <AgentPresenceLayer activity={activity} editor={editor} file="landing" {...props} />
    </div>
  )
}

const render = (props: Parameters<typeof Harness>[0] = {}) =>
  act(() => root.render(<Harness {...props} />))
const send = (message: ActivityMessage) => act(() => dispatch(message))
const event = (patch: Partial<AgentEvent>): AgentEvent => ({
  id: 1,
  project: 'p',
  file: 'landing',
  action: 'edit',
  label: 'Editing the button',
  at: Date.now(),
  phase: 'start',
  ...patch,
})
const draft = (patch: Partial<Draft>): Draft => ({
  call: 'call-1',
  project: 'p',
  file: 'landing',
  state: 'writing',
  group: 'Hero',
  artboards: [{ name: 'Calm', html: '<body><h1>Hi', done: false }],
  at: Date.now(),
  ...patch,
})
const pill = () => container.querySelector('.c4a-presence-pill')
const stop = () => container.querySelector<HTMLButtonElement>('.c4a-presence-stop')

describe('AgentPresenceLayer', () => {
  test('the pill shows while the turn runs, with Stop calling onStop', () => {
    const onStop = vi.fn()
    render({ onStop })
    expect(pill()?.hasAttribute('data-on')).toBe(false)
    expect(stop()).toBeNull()
    send({ type: 'status', status: { busy: true, canStop: true } })
    expect(pill()?.hasAttribute('data-on')).toBe(true)
    expect(pill()?.textContent).toContain('Agent is working')
    act(() => stop()?.click())
    expect(onStop).toHaveBeenCalledOnce()
    expect(stop()?.disabled).toBe(true)
    expect(pill()?.textContent).toContain('Stopping Agent')
    send({ type: 'status', status: { busy: false, canStop: false } })
    expect(pill()?.hasAttribute('data-on')).toBe(false)
    expect(stop()).toBeNull()
  })

  test('without onStop there is no Stop button', () => {
    render()
    send({ type: 'status', status: { busy: true, canStop: true } })
    expect(stop()).toBeNull()
  })

  test('a start event on another file goes to onOtherFile and draws nothing', () => {
    const onOtherFile = vi.fn()
    render({ onOtherFile })
    send({ type: 'agent', event: event({ file: 'pricing', artboard: 'plans' }) })
    send({ type: 'agent', event: event({ id: 2, file: 'pricing', phase: 'end', ok: true }) })
    expect(onOtherFile).toHaveBeenCalledExactlyOnceWith('pricing', 'plans')
    expect(container.querySelector('.c4a-presence-label')).toBeNull()
    expect(container.querySelector('.c4a-presence-cursor[data-visible]')).toBeNull()
    expect(pill()?.hasAttribute('data-on')).toBe(false)
  })

  test('an event on this file shows its label', () => {
    const onOtherFile = vi.fn()
    render({ onOtherFile })
    send({ type: 'agent', event: event({ artboard: 'home', target: { nodeId: '0' } }) })
    expect(onOtherFile).not.toHaveBeenCalled()
    expect(container.querySelector('.c4a-presence-label')?.textContent).toBe('Editing the button')
  })

  test('a writing draft shows a placeholder; a failed one says why', () => {
    render()
    send({ type: 'draft', draft: draft({}) })
    const box = container.querySelector('.c4a-draft')
    expect(box?.querySelector('.c4a-draft-header')?.textContent).toBe('Calm')
    expect(box?.querySelector('.c4a-draft-page')?.hasAttribute('data-writing')).toBe(true)
    expect(box?.querySelector('iframe')?.getAttribute('sandbox')).toBe('')
    expect(container.querySelector('.c4a-presence-label')?.textContent).toBe('Creating Hero')
    expect(pill()?.textContent).toContain('Agent is creating Hero')
    expect(document.querySelector('.c4a-viewport')?.hasAttribute('data-c4a-drafting')).toBe(true)

    send({ type: 'draft', draft: draft({ state: 'failed', reason: 'failed' }) })
    expect(box?.hasAttribute('data-failed')).toBe(true)
    expect(box?.querySelector('.c4a-draft-failure')?.textContent).toBe(
      'Agent could not create Hero',
    )
    expect(container.querySelector('.c4a-presence-live')?.textContent).toBe(
      'Agent could not create Hero',
    )
  })

  test('drafts of another file and drafts that ended before the layer saw them draw nothing', () => {
    const onOtherFile = vi.fn()
    render({ onOtherFile })
    send({ type: 'draft', draft: draft({ file: 'pricing' }) })
    send({ type: 'draft', draft: draft({ call: 'old', state: 'created', ids: ['hero'] }) })
    expect(container.querySelector('.c4a-draft')).toBeNull()
    expect(onOtherFile).toHaveBeenCalledExactlyOnceWith('pricing')
  })
})
