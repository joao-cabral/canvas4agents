import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { type CanvasEditor, useCanvasEditor } from '../editor/use-canvas-editor.js'
import { createCanvasCopy } from '../i18n/index.js'
import { ArtboardCanvas, type ArtboardCanvasProps } from './artboard-canvas.js'
import { type CanvasCamera, cameraToShow, DOT_GAP, dotTile, interpolateCamera } from './camera.js'

// Hosts move the camera (an agent's cursor following its work, page zoom steps) and show one
// artboard at a time. Before this API they read the camera back from the world's CSS transform and
// moved it with synthetic wheel events, and hid the other artboards with CSS.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

const copy = createCanvasCopy('en')
const ARTBOARDS = [
  { id: 'home', name: 'Home', html: '<h1>Home</h1>' },
  { id: 'about', name: 'About', html: '<h1>About</h1>' },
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

const render = (props: Partial<ArtboardCanvasProps> = {}) =>
  act(() => root.render(<Harness {...props} />))
const world = () => container.querySelector<HTMLElement>('.c4a-world')
const shown = () =>
  [...container.querySelectorAll('.c4a-artboard')].map((element) =>
    element.getAttribute('data-artboard-id'),
  )

describe('camera control', () => {
  test('set, panBy and fit move the world and reach subscribers', () => {
    render()
    const seen: CanvasCamera[] = []
    const unsubscribe = editor.camera.subscribe((camera) => seen.push(camera))
    const fitted = editor.camera.get()
    act(() => editor.camera.set({ x: 10, y: 20, zoom: 0.5 }))
    expect(world()?.style.transform).toBe('translate(10px, 20px) scale(0.5)')
    act(() => editor.camera.panBy(5, -5))
    expect(editor.camera.get()).toEqual({ x: 15, y: 15, zoom: 0.5 })
    act(() => editor.camera.fit())
    expect(editor.camera.get()).toEqual(fitted)
    unsubscribe()
    expect(seen.map((camera) => camera.x)).toEqual([10, 15, fitted?.x])
  })

  test('artboardRect is in world px, side by side', () => {
    render()
    const home = editor.camera.artboardRect('home')
    const about = editor.camera.artboardRect('about')
    expect(home?.x).toBe(0)
    expect(about?.x).toBeGreaterThan(home?.width ?? 0)
  })

  test('animateTo with duration 0 jumps to the fitted camera', () => {
    render()
    act(() => editor.camera.animateTo({ x: 0, y: 0, width: 400, height: 300 }, { duration: 0 }))
    expect(editor.camera.get()?.zoom).toBeGreaterThan(0)
  })

  test('without a canvas every call is a no-op', () => {
    act(() => root.render(<EditorOnly />))
    expect(editor.camera.get()).toBeUndefined()
    expect(() => editor.camera.panBy(1, 1)).not.toThrow()
  })
})

function EditorOnly() {
  editor = useCanvasEditor({ artboards: ARTBOARDS, copy })
  return null
}

describe('page mode', () => {
  test('shows one artboard and keeps the others in the editor', () => {
    render({ page: 'about' })
    expect(shown()).toEqual(['about'])
    expect(editor.artboards.map((artboard) => artboard.id)).toEqual(['home', 'about'])
    expect(editor.htmlOf('home')).toContain('Home')
    expect(editor.camera.artboardRect('about')?.x).toBe(0)
    render()
    expect(shown()).toEqual(['home', 'about'])
  })

  test('an unknown page shows every artboard', () => {
    render({ page: 'gone' })
    expect(shown()).toEqual(['home', 'about'])
  })
})

describe('dots background', () => {
  test('sets the tile on the viewport only when asked', () => {
    render()
    const viewport = () => container.querySelector<HTMLElement>('.c4a-viewport')
    expect(viewport()?.style.getPropertyValue('--c4a-dot-size')).toBe('')
    render({ background: 'dots' })
    act(() => editor.camera.set({ x: 37, y: -5, zoom: 1 }))
    expect(viewport()?.dataset.background).toBe('dots')
    expect(viewport()?.style.getPropertyValue('--c4a-dot-size')).toBe(`${DOT_GAP}px`)
    expect(viewport()?.style.getPropertyValue('--c4a-dot-x')).toBe('5px')
  })
})

describe('camera math', () => {
  test('dotTile scales the gap with the zoom and wraps the offset into one tile', () => {
    expect(dotTile({ x: 37, y: -5, zoom: 1 })).toEqual({ size: DOT_GAP, x: 5, y: -5 })
    expect(dotTile({ x: 0, y: 0, zoom: 2 }).size).toBe(DOT_GAP * 2)
  })

  test('dotTile leaves out rows of dots when they would crowd together', () => {
    const tile = dotTile({ x: 0, y: 0, zoom: 0.1 })
    expect(tile.size).toBeGreaterThanOrEqual(10)
    expect(Number.isInteger(Math.log2(tile.size / (DOT_GAP * 0.1)))).toBe(true)
  })

  test('cameraToShow centers the rectangle and caps the zoom', () => {
    const camera = cameraToShow(
      { x: 0, y: 0, width: 200, height: 100 },
      { width: 1000, height: 800 },
    )
    expect(camera).toEqual({ zoom: 1, x: 400, y: 350 })
    const wide = cameraToShow(
      { x: 0, y: 0, width: 2000, height: 100 },
      { width: 1096, height: 800 },
      { padding: 48 },
    )
    expect(wide.zoom).toBe(0.5)
  })

  test('interpolateCamera ends on the target', () => {
    const from = { x: 0, y: 0, zoom: 1 }
    const to = { x: 100, y: 50, zoom: 0.25 }
    expect(interpolateCamera(from, to, 1)).toEqual(to)
    expect(interpolateCamera(from, to, 0.5).zoom).toBeCloseTo(0.5)
  })
})
