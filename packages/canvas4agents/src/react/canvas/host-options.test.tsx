import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { ArtboardNode } from '../../protocol.js'
import {
  type CanvasEditor,
  type CanvasEditorOptions,
  type CanvasKeyInput,
  useCanvasEditor,
} from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { type CanvasInsertable, DEFAULT_INSERTABLES } from '../insert/insertables.js'
import { SelectionBubble } from '../selection/selection-bubble.js'
import type { ArtboardCommands } from '../types.js'
import { ArtboardCanvas, type ArtboardCanvasProps } from './artboard-canvas.js'

// Hosts plug their own controls into the canvas through these options. Without them they hid the
// canvas's buttons with CSS by label and trapped the editor's key hook, which broke silently on
// any change of label or effect order.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const copy = createCanvasCopy('en')
const ARTBOARDS = [{ id: 'home', name: 'Home', html: '<h1>Hello</h1>' }]

let root: Root
let container: HTMLDivElement
let editor: CanvasEditor

// jsdom has no ResizeObserver; the canvas only uses it to follow its own size.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function Harness({
  options,
  props,
}: {
  options?: Partial<CanvasEditorOptions>
  props?: Partial<ArtboardCanvasProps>
}) {
  editor = useCanvasEditor({ artboards: ARTBOARDS, copy, ...options })
  return <ArtboardCanvas editor={editor} {...props} />
}

function render(node: ReactNode) {
  act(() => root.render(node))
}

const toolbarButton = (label: string) =>
  container.querySelector(`.c4a-tool-bar button[aria-label=${JSON.stringify(label)}]`)

const key = (input: Partial<CanvasKeyInput>): CanvasKeyInput => ({
  key: 'i',
  code: 'KeyI',
  meta: false,
  ctrl: false,
  shift: false,
  alt: false,
  phase: 'down',
  ...input,
})

describe('host options of the canvas', () => {
  test('undo and redo are in the toolbar by default and can be left out', () => {
    render(<Harness />)
    expect(toolbarButton(copy.undo)).not.toBeNull()
    expect(toolbarButton(copy.redo)).not.toBeNull()
    render(<Harness props={{ toolbarHistory: 'none' }} />)
    expect(toolbarButton(copy.undo)).toBeNull()
    expect(toolbarButton(copy.redo)).toBeNull()
  })

  test('an insertable with toolbar: false stays insertable without a toolbar button', () => {
    const hidden: CanvasInsertable = {
      kind: 'pricing',
      label: 'Pricing table',
      html: () => '<div>Pricing</div>',
      toolbar: false,
    }
    render(<Harness options={{ insertables: [...DEFAULT_INSERTABLES, hidden] }} />)
    expect(toolbarButton('Pricing table')).toBeNull()
    expect(editor.insertables.some((insertable) => insertable.kind === 'pricing')).toBe(true)
  })

  test('key handlers run before the canvas keys and can take a key', () => {
    const seen: string[] = []
    const handler = (input: CanvasKeyInput) => {
      seen.push(input.key)
      return input.key === 'i' || input.key === 'h'
    }
    render(<Harness options={{ keyHandlers: [handler] }} />)
    let taken = false
    act(() => {
      taken = editor.handleKey(key({ key: 'i' }))
    })
    expect(taken).toBe(true)
    // H is the hand tool: the host's handler took it first, so the tool did not change.
    act(() => {
      editor.handleKey(key({ key: 'h', code: 'KeyH' }))
    })
    expect(editor.tool).toBe('select')
    act(() => {
      editor.handleKey(key({ key: 'v', code: 'KeyV' }))
    })
    expect(seen).toEqual(['i', 'h', 'v'])
  })

  test('without a handler taking it, a canvas key still works', () => {
    render(<Harness options={{ keyHandlers: [() => false] }} />)
    act(() => {
      editor.handleKey(key({ key: 'h', code: 'KeyH' }))
    })
    expect(editor.tool).toBe('hand')
  })
})

describe('host actions in the selection bubble', () => {
  const node: ArtboardNode = {
    nodeId: '0.0',
    path: '0.0',
    tag: 'h1',
    id: '',
    classes: [],
    text: 'Hello',
    rect: { x: 0, y: 0, width: 100, height: 40 },
    styles: {},
    inline: {},
    rules: [],
    inherited: [],
    parent: null,
    attributes: {},
    marker: null,
    ancestors: [],
    editableText: true,
    hidden: false,
    locked: false,
    childCount: 0,
  }
  const commands = new Proxy({} as ArtboardCommands, {
    get: (_target, name) =>
      name === 'getRootVariables'
        ? async () => ({})
        : name === 'textStyles'
          ? async () => []
          : async () => ({ ok: true }),
  })

  test('render after the bubble buttons, before the ⋯ menu', () => {
    render(
      <SelectionBubble
        actions={
          <button className="c4a-bubble-button" type="button">
            Chat
          </button>
        }
        commands={commands}
        copy={copy}
        editable
        node={node}
        revision="1"
        scope="base"
      />,
    )
    const bubble = container.querySelector('.c4a-bubble')
    const buttons = [...(bubble?.querySelectorAll(':scope > button') ?? [])]
    const chat = buttons.findIndex((button) => button.textContent === 'Chat')
    expect(chat).toBeGreaterThan(0)
    expect(bubble?.querySelector('.c4a-bubble-separator')).not.toBeNull()
  })
})
