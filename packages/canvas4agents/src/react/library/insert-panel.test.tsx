import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { ArtboardCanvas } from '../canvas/artboard-canvas.js'
import {
  type CanvasEditor,
  type CanvasKeyInput,
  useCanvasEditor,
} from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { InsertButton, InsertPanel, type InsertPanelState, useInsertPanel } from './insert-panel.js'
import { LIBRARY, LIBRARY_GROUPS, TOOLBAR_KINDS } from './library.js'
import { LIBRARY_INSERTABLES, PROJECT_GROUP, projectInsertables } from './library-insertables.js'

// The panel is how people reach the 45 wireframe components and the project's own; the toolbar
// keeps only a few. A kind missing from the editor's insertables cannot be inserted at all, and a
// project component past the insert limit must say why instead of failing silently in the bridge.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const copy = createCanvasCopy('en')
const ARTBOARDS = [{ id: 'home', name: 'Home', html: '<h1>Home</h1>' }]
const PROJECT = projectInsertables([
  {
    name: 'Button',
    variants: [
      {
        variant: 'primary',
        artboard: 'buttons',
        html: '<button data-component="Button">Go</button>',
      },
      {
        variant: 'default',
        artboard: 'buttons',
        html: '<button data-component="Button">Plain</button>',
      },
    ],
  },
  {
    name: 'SiteHeader',
    variants: [
      {
        variant: 'default',
        artboard: 'layout',
        html: '<header data-component="SiteHeader">x</header>',
      },
    ],
  },
  {
    name: 'Huge',
    variants: [
      {
        variant: 'default',
        artboard: 'big',
        html: `<div data-component="Huge">${'x'.repeat(4000)}</div>`,
      },
    ],
  },
])

let root: Root
let container: HTMLDivElement
let editor: CanvasEditor
let panel: InsertPanelState
let statuses: string[]

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  statuses = []
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function Harness() {
  panel = useInsertPanel()
  editor = useCanvasEditor({
    artboards: ARTBOARDS,
    copy,
    insertables: [...LIBRARY_INSERTABLES, ...PROJECT],
    keyHandlers: [panel.keyHandler],
  })
  return (
    <div style={{ position: 'relative' }}>
      <ArtboardCanvas
        editor={editor}
        toolbarExtras={<InsertButton editor={editor} state={panel} />}
      />
      <InsertPanel
        editor={editor}
        groupNotes={{ [PROJECT_GROUP]: 'No project components yet.' }}
        groups={[PROJECT_GROUP]}
        onStatus={(text) => statuses.push(text)}
        state={panel}
      />
    </div>
  )
}

const render = () => act(() => root.render(<Harness />))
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
const panelElement = () => document.querySelector('.c4a-insert-panel')
const items = () =>
  [...document.querySelectorAll('.c4a-insert-item .c4a-insert-label')].map(
    (label) => label.textContent,
  )

describe('library insertables', () => {
  test('the toolbar keeps its few; every kind stays insertable', () => {
    render()
    const toolbar = [...container.querySelectorAll('.c4a-tool-bar .c4a-tool[draggable="true"]')]
    expect(toolbar.map((button) => button.getAttribute('aria-label'))).toEqual(
      TOOLBAR_KINDS.map((kind) => LIBRARY.find((item) => item.kind === kind)?.label),
    )
    expect(editor.insertables.length).toBe(LIBRARY.length + PROJECT.length)
  })

  test('project components: one per variant, page parts between sections, too large disabled', () => {
    expect(
      PROJECT.map((entry) => [entry.kind, entry.label, entry.placement, Boolean(entry.disabled)]),
    ).toEqual([
      ['project-button-primary', 'Button · primary', 'element', false],
      ['project-button-default', 'Button', 'element', false],
      ['project-site-header-default', 'SiteHeader', 'section', false],
      ['project-huge-default', 'Huge', 'element', true],
    ])
    expect(PROJECT.every((entry) => entry.toolbar === false && entry.group === PROJECT_GROUP)).toBe(
      true,
    )
  })
})

describe('InsertPanel', () => {
  test('I opens it, typing searches, Escape closes it', () => {
    render()
    expect(panelElement()).toBeNull()
    act(() => {
      editor.handleKey(key({}))
    })
    expect(panelElement()).not.toBeNull()
    expect(
      [...document.querySelectorAll('.c4a-insert-chip')].map((chip) => chip.textContent),
    ).toEqual(['All', PROJECT_GROUP, ...LIBRARY_GROUPS])
    for (const letter of 'hero') act(() => void editor.handleKey(key({ key: letter, code: '' })))
    expect(document.querySelector<HTMLInputElement>('.c4a-insert-search')?.value).toBe('hero')
    expect(items()).toEqual(['Hero'])
    act(() => void editor.handleKey(key({ key: 'Escape', code: 'Escape' })))
    expect(panelElement()).toBeNull()
  })

  test('picking one starts insert mode for it and closes the panel', () => {
    render()
    act(() => panel.setOpen(true))
    const pricing = [...document.querySelectorAll<HTMLButtonElement>('.c4a-insert-item')].find(
      (button) => button.textContent === 'Pricing',
    )
    act(() => pricing?.click())
    expect(editor.insertMode).toBe(true)
    expect(editor.insertKind).toBe('pricing')
    expect(panelElement()).toBeNull()
    expect(statuses.at(-1)).toMatch(/Click where the pricing goes/)
  })

  test('a disabled one says why and does not insert', () => {
    render()
    act(() => panel.setOpen(true))
    const huge = [...document.querySelectorAll<HTMLButtonElement>('.c4a-insert-item')].find(
      (button) => button.textContent?.startsWith('Huge'),
    )
    act(() => huge?.click())
    expect(editor.insertMode).toBe(false)
    expect(statuses.at(-1)).toMatch(/Huge has 4\d{3} characters; the canvas inserts up to 4000/)
  })

  test('the toolbar button toggles it', () => {
    render()
    const button = container.querySelector<HTMLButtonElement>('[data-c4a-insert-toggle]')
    act(() => button?.click())
    expect(panelElement()).not.toBeNull()
    act(() => button?.click())
    expect(panelElement()).toBeNull()
  })
})
