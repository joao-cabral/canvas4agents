import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type CanvasEditor, useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { ArtboardCanvas, type ArtboardCanvasProps } from './artboard-canvas.js'
import { WorldItem, type WorldItemProps } from './world-item.js'

// A camera move rendered every artboard on every frame, so its cost grew with their number.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

describe('WorldItem', () => {
  const item = { left: 0, top: 0, width: 1000, height: 800 }
  const box = { width: 1000, height: 800 }
  const draw = vi.fn((_: typeof item, zoom: number) => <i>{zoom}</i>)
  const show = (props: Partial<WorldItemProps<typeof item>>) =>
    act(() =>
      root.render(
        <WorldItem
          box={box}
          camera={{ x: 0, y: 0, zoom: 1 }}
          item={item}
          render={draw}
          {...props}
        />,
      ),
    )
  beforeEach(() => {
    draw.mockClear()
    show({})
  })

  test('a pan does not draw it again; a zoom does', () => {
    show({ camera: { x: 50, y: 20, zoom: 1 } })
    expect(draw).toHaveBeenCalledTimes(1)
    show({ camera: { x: 50, y: 20, zoom: 0.5 } })
    expect(draw).toHaveBeenCalledTimes(2)
  })

  test('off screen it skips the zoom, and catches up as it comes back', () => {
    show({ camera: { x: 9000, y: 0, zoom: 0.5 } })
    show({ camera: { x: 9000, y: 0, zoom: 0.4 } })
    expect(container.textContent).toBe('1')
    // A pan at the same zoom as the last skipped one: what counts is the zoom it was drawn at.
    show({ camera: { x: 100, y: 0, zoom: 0.4 } })
    expect(container.textContent).toBe('0.4')
  })

  test('a header drawn zoomed out does not come into view at its old size', () => {
    show({ camera: { x: 0, y: 0, zoom: 0.1 } })
    // Just under the screen, zoomed in ten times: a header of 36 px would now be 360 px tall.
    show({ camera: { x: 0, y: 1100, zoom: 1 } })
    expect(container.textContent).toBe('1')
  })

  test('one with a selection or pins follows every move', () => {
    show({ follow: true })
    draw.mockClear()
    show({ follow: true, camera: { x: 50, y: 20, zoom: 1 } })
    expect(draw).toHaveBeenCalledTimes(1)
  })

  test('new content or state draws it, also off screen', () => {
    const away = { x: 9000, y: 0, zoom: 1 }
    show({ camera: away })
    draw.mockClear()
    show({ camera: away, item: { ...item } })
    show({ camera: away, item, live: true })
    expect(draw).toHaveBeenCalledTimes(2)
  })
})

const copy = createCanvasCopy('en')
const ARTBOARDS = [
  { id: 'home', name: 'Home', html: '<h1>Home</h1>' },
  { id: 'about', name: 'About', html: '<h1>About</h1>' },
]
let editor: CanvasEditor
function Harness(props: Partial<ArtboardCanvasProps>) {
  editor = useCanvasEditor({ artboards: ARTBOARDS, copy })
  return <ArtboardCanvas editor={editor} {...props} />
}

describe('artboards in the canvas', () => {
  test('a camera move draws none of them again, and a selection shows at once', () => {
    const actions = vi.fn((id: string) => <i>{id}</i>)
    act(() => root.render(<Harness renderArtboardActions={actions} />))
    act(() => editor.camera.set({ x: 0, y: 0, zoom: 1 }))
    actions.mockClear()
    act(() => editor.camera.panBy(30, 10))
    act(() => editor.camera.panBy(30, 10))
    expect(actions).not.toHaveBeenCalled()
    act(() => editor.selectArtboard('about'))
    const about = container.querySelector<HTMLElement>('[data-artboard-id="about"]')
    expect(about?.dataset.selected).toBe('true')
  })
})
