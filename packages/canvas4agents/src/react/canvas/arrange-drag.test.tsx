import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ArrangeMove } from '../../agent/arrange.js'
import { type CanvasEditor, useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { ArtboardCanvas, type ArtboardCanvasProps } from './artboard-canvas.js'

// Dragging an artboard by its name: a click still selects, past a few px the drag shows where it
// lands, and the drop hands the host the moves canvas_arrange takes.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const copy = createCanvasCopy('en')
// Side by side at zoom 1: a at 0, b at 1344, c at 2688 (1280 wide, 900 tall before a measure).
const ARTBOARDS = [
  { id: 'a', name: 'A', html: '<h1>A</h1>' },
  { id: 'b', name: 'B', html: '<h1>B</h1>' },
  { id: 'c', name: 'C', html: '<h1>C</h1>' },
]

let root: Root
let container: HTMLDivElement
let editor: CanvasEditor

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function Harness(props: Partial<ArtboardCanvasProps>) {
  editor = useCanvasEditor({ artboards: ARTBOARDS, copy })
  return <ArtboardCanvas editor={editor} {...props} />
}

const render = (props: Partial<ArtboardCanvasProps> = {}) => {
  act(() => root.render(<Harness {...props} />))
  act(() => editor.camera.set({ x: 0, y: 0, zoom: 1 }))
}

const nameOf = (id: string) =>
  container.querySelector<HTMLButtonElement>(
    `.c4a-artboard[data-artboard-id="${id}"] .c4a-artboard-name`,
  ) as HTMLButtonElement

const pointer = (target: Element, type: string, x: number, y: number) =>
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        pointerId: 7,
        button: 0,
      }),
    )
  })

describe('dragging an artboard by its name', () => {
  test('drops before an artboard: the host gets the move', () => {
    const onArrange = vi.fn<(moves: ArrangeMove[], id: string) => void>()
    render({ onArrange })
    const name = nameOf('c')
    pointer(name, 'pointerdown', 2700, -20)
    pointer(name, 'pointermove', 1500, 400)
    // Mid drag: the artboard dims, a ghost follows, a bar shows where it lands.
    expect(container.querySelector('[data-artboard-id="c"]')?.hasAttribute('data-moving')).toBe(
      true,
    )
    expect(container.querySelector('.c4a-arrange-ghost')).not.toBeNull()
    const bar = container.querySelector<HTMLElement>('.c4a-arrange-drop[data-kind="line"]')
    expect(bar?.style.left).toBe(`${1344 - 32 - 1.5}px`)
    // The iframes are covered so they do not take the pointer.
    expect(container.querySelector('.c4a-drag-layer')).not.toBeNull()
    pointer(name, 'pointerup', 1500, 400)
    expect(onArrange).toHaveBeenCalledWith([{ op: 'move', artboards: ['c'], before: 'b' }], 'c')
    expect(container.querySelector('.c4a-arrange-drop')).toBeNull()
    expect(container.querySelector('[data-moving]')).toBeNull()
  })

  test('drops into a new row below an artboard', () => {
    const onArrange = vi.fn()
    render({ onArrange })
    const name = nameOf('a')
    pointer(name, 'pointerdown', 20, -20)
    pointer(name, 'pointermove', 2000, 1000)
    expect(container.querySelector('.c4a-arrange-drop')?.getAttribute('data-kind')).toBe('line')
    pointer(name, 'pointerup', 2000, 1000)
    expect(onArrange).toHaveBeenCalledWith([{ op: 'move', artboards: ['a'], below: 'b' }], 'a')
  })

  test('a move under the threshold is a click: it selects, and nothing moves', () => {
    const onArrange = vi.fn()
    render({ onArrange })
    const name = nameOf('b')
    pointer(name, 'pointerdown', 1400, -20)
    pointer(name, 'pointermove', 1402, -19)
    expect(container.querySelector('.c4a-arrange-ghost')).toBeNull()
    pointer(name, 'pointerup', 1402, -19)
    act(() => name.click())
    expect(onArrange).not.toHaveBeenCalled()
    expect(editor.activeArtboardId).toBe('b')
  })

  test('Escape cancels the drag; a drop where it already is sends nothing', () => {
    const onArrange = vi.fn()
    render({ onArrange })
    const name = nameOf('b')
    pointer(name, 'pointerdown', 1400, -20)
    pointer(name, 'pointermove', 300, 400)
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('.c4a-arrange-ghost')).toBeNull()
    pointer(name, 'pointerup', 300, 400)
    expect(onArrange).not.toHaveBeenCalled()
    // Right of A is where B is.
    pointer(name, 'pointerdown', 1400, -20)
    pointer(name, 'pointermove', 1000, 400)
    expect(container.querySelector('.c4a-arrange-drop')).toBeNull()
    pointer(name, 'pointerup', 1000, 400)
    expect(onArrange).not.toHaveBeenCalled()
  })

  test('without onArrange, or in page mode, a name does not drag', () => {
    render()
    expect(nameOf('a').hasAttribute('data-draggable')).toBe(false)
    render({ onArrange: () => {}, page: 'a' })
    expect(nameOf('a').hasAttribute('data-draggable')).toBe(false)
    render({ onArrange: () => {} })
    expect(nameOf('a').hasAttribute('data-draggable')).toBe(true)
  })
})
