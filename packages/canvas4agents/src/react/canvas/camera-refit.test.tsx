import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type CanvasEditor, useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { ArtboardCanvas } from './artboard-canvas.js'

// The canvas in a host frame that settles after the first paint (a chat card, then a 370 px side
// panel): fitted to each size until the person moves the camera, then left where they put it.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const observers = new Set<ResizeObserverCallback>()
const original = globalThis.ResizeObserver
const copy = createCanvasCopy('en')
const ARTBOARDS = [
  { id: 'home', name: 'Home', html: '<h1>Home</h1>', width: 1280 },
  { id: 'pricing', name: 'Pricing', html: '<h1>Pricing</h1>', width: 1280 },
]

let root: Root
let container: HTMLDivElement
let editor: CanvasEditor

beforeEach(() => {
  globalThis.ResizeObserver = class {
    #callback: ResizeObserverCallback
    constructor(callback: ResizeObserverCallback) {
      this.#callback = callback
    }
    observe() {
      observers.add(this.#callback)
    }
    unobserve() {}
    disconnect() {
      observers.delete(this.#callback)
    }
  } as unknown as typeof ResizeObserver
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  observers.clear()
  globalThis.ResizeObserver = original
})

function Harness() {
  editor = useCanvasEditor({ artboards: ARTBOARDS, copy })
  return <ArtboardCanvas editor={editor} />
}

const resize = (width: number, height: number) =>
  act(() => {
    const entry = { contentRect: { width, height } } as ResizeObserverEntry
    for (const callback of [...observers]) callback([entry], {} as ResizeObserver)
  })

const fittedZoom = (width: number) => (width - 64) / (1280 * 2 + 64)

describe('the camera in a frame that changes size', () => {
  test('refits on every resize until the person moves it', () => {
    act(() => root.render(<Harness />))
    resize(700, 420)
    expect(editor.camera.get()?.zoom).toBeCloseTo(fittedZoom(700))
    resize(370, 1000)
    expect(editor.camera.get()?.zoom).toBeCloseTo(fittedZoom(370))
    expect(editor.camera.get()?.x).toBe(32)
  })

  test('pinned by a program (the agent adding artboards), it still refits', () => {
    act(() => root.render(<Harness />))
    resize(700, 420)
    act(() => editor.camera.pin())
    act(() => editor.camera.panBy(-40, 0))
    resize(370, 1000)
    const camera = editor.camera.get()
    expect(camera?.zoom).toBeCloseTo(fittedZoom(370))
    // The program's pan is kept, in world px.
    expect(camera?.x).toBeCloseTo(32 - (40 / fittedZoom(700)) * fittedZoom(370))
  })

  test('an artboard shown by a program is refitted to the new width', () => {
    act(() => root.render(<Harness />))
    resize(700, 420)
    act(() => editor.camera.focusArtboard('pricing'))
    resize(370, 1000)
    const camera = editor.camera.get()
    const zoom = (370 - 64) / 1280
    expect(camera?.zoom).toBeCloseTo(zoom)
    expect(camera?.x).toBeCloseTo(32 - (1280 + 64) * zoom)
  })

  test('once the person zooms, a resize keeps their camera', () => {
    act(() => root.render(<Harness />))
    resize(700, 420)
    act(() => editor.camera.zoomAt(2))
    const theirs = editor.camera.get()
    resize(370, 1000)
    expect(editor.camera.get()).toEqual(theirs)
    act(() => editor.camera.fit())
    expect(editor.camera.get()?.zoom).toBeCloseTo(fittedZoom(370))
  })
})
