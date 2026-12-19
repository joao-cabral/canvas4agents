import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { ArtboardCanvas } from '../canvas/artboard-canvas.js'
import { type CanvasEditor, useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import type { CanvasArtboard } from '../types.js'

// Drawing is how a person points at a page for the agent: the pen must be one click or one key
// away, Escape must always get out of it, and a host that does not want it can turn it off.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const copy = createCanvasCopy('en')
const ARTBOARDS: CanvasArtboard[] = [{ id: 'home', name: 'Home', html: '<h1>Home</h1>' }]

function Harness({
  drawing,
  onEditor,
}: {
  drawing?: boolean
  onEditor: (editor: CanvasEditor) => void
}) {
  const editor = useCanvasEditor({
    artboards: ARTBOARDS,
    copy,
    ...(drawing === undefined ? {} : { drawing }),
  })
  onEditor(editor)
  return <ArtboardCanvas editor={editor} />
}

describe('draw tool', () => {
  let container: HTMLDivElement
  let root: Root
  let editor: CanvasEditor | undefined
  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  const render = async (drawing?: boolean) => {
    await act(async () => {
      root.render(
        <Harness
          drawing={drawing}
          onEditor={(next) => {
            editor = next
          }}
        />,
      )
    })
  }
  const pen = () => container.querySelector<HTMLButtonElement>('button[aria-label="Draw (P)"]')
  const press = async (key: string) => {
    const canvas = container.querySelector('.c4a-root')
    await act(async () => {
      canvas?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })
  }

  test('the pen button and P turn drawing on, with the pen options; Escape turns it off', async () => {
    await render()
    expect(pen()?.title).toBe('Draw (P)')
    expect(pen()?.getAttribute('aria-pressed')).toBe('false')
    expect(container.querySelector('.c4a-draw-layer')).toBeNull()

    await press('p')
    expect(editor?.tool).toBe('draw')
    expect(pen()?.getAttribute('aria-pressed')).toBe('true')
    expect(container.querySelector('.c4a-draw-layer')).not.toBeNull()
    const options = container.querySelector('[role="group"][aria-label="Pen"]')
    expect(
      [...(options?.querySelectorAll('button') ?? [])].map((button) =>
        button.getAttribute('aria-label'),
      ),
    ).toEqual(['Pen color: Dark', 'Pen color: Blue', 'Pen color: Red', 'Thin', 'Thick'])

    // A pen option changes the pen and stays in draw mode.
    const thick = container.querySelector<HTMLButtonElement>('button[aria-label="Thick"]')
    await act(async () => thick?.click())
    expect(editor?.pen.size).toBe('thick')
    expect(thick?.getAttribute('aria-pressed')).toBe('true')

    await press('Escape')
    expect(editor?.tool).toBe('select')
    expect(container.querySelector('.c4a-draw-layer')).toBeNull()
    expect(container.querySelector('[aria-label="Pen"]')).toBeNull()

    await act(async () => pen()?.click())
    expect(editor?.tool).toBe('draw')
    // Another tool leaves it.
    await press('v')
    expect(editor?.tool).toBe('select')
  })

  test('drawing: false hides the pen and P does nothing', async () => {
    await render(false)
    expect(pen()).toBeNull()
    await press('p')
    expect(editor?.tool).toBe('select')
    expect(container.querySelector('.c4a-draw-layer')).toBeNull()
  })

  test('a press outside every artboard draws nothing', async () => {
    await render()
    await press('p')
    const layer = container.querySelector('.c4a-draw-layer')
    await act(async () => {
      layer?.dispatchEvent(
        new PointerEvent('pointerdown', { bubbles: true, clientX: -500, clientY: -500 }),
      )
      layer?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    })
    expect(container.querySelector('.c4a-draw-ink path')?.getAttribute('d') ?? '').toBe('')
    expect(editor?.documents.read('home')?.undo.length ?? 0).toBe(0)
  })
})
