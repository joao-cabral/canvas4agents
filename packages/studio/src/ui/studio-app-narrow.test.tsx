import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { memoryStudioApi } from './memory-api.js'
import { StudioApp } from './studio-app.js'

// In a chat's side panel (about 240 px) the Studio's top is one pill: the switchers and "⋯",
// which must hold everything the other pills had (undo, redo, the zoom, the view, Preview,
// Settings, Export) and run it.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const WIDTH = 240
const original = globalThis.ResizeObserver

const seed = () =>
  memoryStudioApi({
    projects: [
      {
        key: 'demo',
        name: 'Demo',
        files: [
          {
            name: 'Main',
            artboards: [
              { id: 'home', name: 'Home', html: '<h1>Home</h1>' },
              { id: 'about', name: 'About', html: '<h1>About</h1>' },
            ],
          },
        ],
      },
    ],
  })

async function until(check: () => boolean, ms = 3000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for the Studio')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

const menu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="More"]')
const item = (text: string) =>
  [...(menu()?.querySelectorAll<HTMLElement>('.c4a-menu-item') ?? [])].find((element) =>
    element.textContent?.includes(text),
  )
const more = () => document.querySelector<HTMLButtonElement>('[data-c4a-more]')
const zoomLabel = () =>
  [...(menu()?.querySelectorAll('*') ?? [])]
    .map((element) => element.textContent ?? '')
    .find((text) => /^Zoom \d+%$/.test(text))

describe('StudioApp in a narrow panel', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    // Every element measures 240 px wide: the Studio and its canvas.
    globalThis.ResizeObserver = class {
      #callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.#callback = callback
      }
      observe() {
        const entry = { contentRect: { width: WIDTH, height: 800 } } as ResizeObserverEntry
        queueMicrotask(() => this.#callback([entry], this as unknown as ResizeObserver))
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    history.replaceState(null, '', '/')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    globalThis.ResizeObserver = original
  })

  test('one pill on top, with "⋯" holding the rest', async () => {
    await act(async () => root.render(<StudioApp api={seed()} pollInterval={20} />))
    await until(() => Boolean(document.querySelector('[data-one-pill]')) && Boolean(more()))
    // No history pill, no zoom pill, no view toggle: "⋯" is in the switchers' pill.
    expect(document.querySelector('[aria-label="History, agent and export"]')).toBeNull()
    expect(document.querySelector('.c4a-view-bar')?.hasAttribute('hidden')).toBe(true)
    expect(document.querySelector('.c4a-studio-view-toggle')).toBeNull()
    expect(more()?.closest('[aria-label="Artboards and view"]')).not.toBeNull()

    await act(async () => more()?.click())
    for (const text of [
      'Undo',
      'Redo',
      'Zoom in',
      'Zoom out',
      'Zoom to fit',
      'Zoom to 100%',
      'Canvas: every artboard',
      'Page: one at a time',
      'Preview',
      'Settings',
    ]) {
      expect(item(text), text).toBeDefined()
    }
    expect(zoomLabel()).toMatch(/^Zoom \d+%$/)
  })

  test('its zoom and view items act on the canvas', async () => {
    await act(async () => root.render(<StudioApp api={seed()} pollInterval={20} />))
    await until(() => Boolean(more()))
    await act(async () => more()?.click())
    await act(async () => item('Zoom to 100%')?.click())
    expect(zoomLabel()).toBe('Zoom 100%')
    await act(async () => item('Zoom in')?.click())
    expect(zoomLabel()).toBe('Zoom 125%')
    await act(async () => item('Zoom to fit')?.click())
    expect(zoomLabel()).not.toBe('Zoom 125%')

    if (!menu()) await act(async () => more()?.click())
    await act(async () => item('Page: one at a time')?.click())
    await until(() => document.querySelector('main')?.getAttribute('data-view') === 'page')
  })
})
