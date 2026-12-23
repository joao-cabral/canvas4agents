import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { type CanvasEditor, useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { ArtboardCanvas } from './artboard-canvas.js'
import type { CanvasCamera } from './camera.js'
import { pinchCamera } from './use-touch-camera.js'

// On a phone the browser used to zoom the whole page, toolbars and all, over a review's designs.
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
let editor: CanvasEditor

beforeEach(() => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(pointer: coarse)',
    addEventListener() {},
    removeEventListener() {},
  }))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

function Harness({ readOnly }: { readOnly: boolean }) {
  editor = useCanvasEditor({ artboards: ARTBOARDS, copy, readOnly })
  return <ArtboardCanvas editor={editor} />
}
const camera = () => editor.camera.get() as CanvasCamera
const viewport = () => container.querySelector('.c4a-viewport') as HTMLElement
function touch(type: string, points: [number, number][]) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const touches = points.map(([clientX, clientY]) => ({ clientX, clientY }))
  Object.assign(event, { touches, targetTouches: touches })
  viewport().dispatchEvent(event)
  return event
}

test('what is under two fingers stays under them, up to the zoom limit', () => {
  const camera = { x: 10, y: 20, zoom: 0.5 }
  const from = { x: 100, y: 100, distance: 50 }
  const to = { x: 120, y: 90, distance: 100 }
  const next = pinchCamera(camera, from, to, (zoom) => zoom)
  expect(next.zoom).toBe(1)
  expect((to.x - next.x) / next.zoom).toBeCloseTo((from.x - camera.x) / camera.zoom)
  expect((to.y - next.y) / next.zoom).toBeCloseTo((from.y - camera.y) / camera.zoom)
  const held = pinchCamera(camera, from, to, () => 0.5)
  expect(held).toEqual({ x: 30, y: 10, zoom: 0.5 })
})

test('no move is lost when several come before the canvas draws', () => {
  act(() => root.render(<Harness readOnly />))
  act(() => editor.camera.set({ x: 0, y: 0, zoom: 0.5 }))
  let move: Event | undefined
  act(() => {
    touch('touchstart', [
      [90, 50],
      [110, 50],
    ])
    for (const spread of [15, 20, 30]) {
      move = touch('touchmove', [
        [100 - spread, 50],
        [100 + spread, 50],
      ])
    }
  })
  expect(camera().zoom).toBeCloseTo(1.5)
  expect(move?.defaultPrevented).toBe(true)
  // One finger lifts and the other goes on, from the same camera.
  const before = camera()
  act(() => {
    touch('touchend', [[70, 50]])
    touch('touchmove', [[80, 55]])
  })
  expect(editor.camera.get()).toEqual({ ...before, x: before.x + 10, y: before.y + 5 })
})

test('an editor keeps its own drags: fingers are left alone', () => {
  act(() => root.render(<Harness readOnly={false} />))
  expect(viewport().hasAttribute('data-touch')).toBe(false)
  const before = editor.camera.get()
  act(() => {
    touch('touchstart', [[10, 10]])
    touch('touchmove', [[60, 60]])
  })
  expect(editor.camera.get()).toEqual(before)
})
