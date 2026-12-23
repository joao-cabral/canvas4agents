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
const chip = (label: string) =>
  menu()?.querySelector<HTMLButtonElement>(`.c4a-studio-menu-chip[aria-label^="${label}"]`)
const row = (label: string) => menu()?.querySelector<HTMLElement>(`fieldset[aria-label="${label}"]`)
const more = () => document.querySelector<HTMLButtonElement>('[data-c4a-more]')
const zoomShown = () => menu()?.querySelector('.c4a-studio-menu-row-value')?.textContent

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
    // Compact rows: history, zoom, view (one shortcut for the toggle).
    expect(row('History')).toBeTruthy()
    expect(row('Zoom')?.textContent).toMatch(/\d+%/)
    expect(row('View')?.querySelectorAll('.c4a-menu-shortcut')).toHaveLength(1)
    expect(row('View')?.textContent).toContain('⇧2')
    for (const label of ['Undo', 'Redo', 'Zoom out', 'Zoom in', 'Zoom to fit', 'Zoom to 100%']) {
      expect(chip(label), label).toBeTruthy()
    }
    expect(item('Preview')).toBeDefined()
    expect(item('Settings')).toBeDefined()
    // Export is one row: its formats are a submenu, with a way back.
    expect(item('PNG')).toBeUndefined()
    await act(async () => item('Export…')?.click())
    expect(item('PNG 2x')).toBeDefined()
    expect(item('Preview')).toBeUndefined()
    await act(async () => item('Export')?.click())
    expect(item('Preview')).toBeDefined()
  })

  test('its zoom and view items act on the canvas', async () => {
    await act(async () => root.render(<StudioApp api={seed()} pollInterval={20} />))
    await until(() => Boolean(more()))
    await act(async () => more()?.click())
    await act(async () => chip('Zoom to 100%')?.click())
    expect(zoomShown()).toBe('100%')
    await act(async () => chip('Zoom in')?.click())
    expect(zoomShown()).toBe('125%')
    await act(async () => chip('Zoom to fit')?.click())
    expect(zoomShown()).not.toBe('125%')
    await act(async () => chip('Page: one at a time')?.click())
    await until(() => document.querySelector('main')?.getAttribute('data-view') === 'page')
  })

  test('the ruler is a tool: in the toolbar without a selection, and on R', async () => {
    await act(async () => root.render(<StudioApp api={seed()} pollInterval={20} />))
    const tools = () => document.querySelector('.c4a-tool-bar')
    const ruler = () => document.querySelector('[role="slider"][aria-label="Page width"]')
    await until(() => Boolean(more() && tools()))
    expect(tools()?.querySelector('[aria-label="Paragraph"]')).toBeNull()

    const button = () => tools()?.querySelector<HTMLButtonElement>('[aria-label^="Ruler"]')
    const folded = () => tools()?.querySelector<HTMLButtonElement>('[data-c4a-tools-more]')
    await until(() => Boolean(button() ?? folded()))
    if (button()) await act(async () => button()?.click())
    else {
      await act(async () => folded()?.click())
      const entry = [...document.querySelectorAll<HTMLElement>('.c4a-menu-item')].find((one) =>
        one.textContent?.startsWith('Ruler'),
      )
      await act(async () => entry?.click())
    }
    await until(() => Boolean(ruler()))

    const press = (key: string) =>
      act(async () => {
        document
          .querySelector('.c4a-root.c4a-canvas')
          ?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
      })
    await press('Escape')
    await until(() => !ruler())
    await press('r')
    await until(() => Boolean(ruler()))
  })

  test('the wheel over the menu scrolls it, and never pans or zooms the canvas', async () => {
    await act(async () => root.render(<StudioApp api={seed()} pollInterval={20} />))
    await until(() => Boolean(more()))
    await act(async () => more()?.click())
    await act(async () => chip('Zoom to 100%')?.click())
    const world = () => document.querySelector<HTMLElement>('.c4a-world')?.style.transform
    const before = world()
    let reached = 0
    const viewport = document.querySelector('.c4a-viewport')
    viewport?.addEventListener('wheel', () => reached++)
    window.addEventListener('wheel', () => reached++, { once: true })
    for (const init of [{ deltaY: 120 }, { deltaY: -40, ctrlKey: true }]) {
      const event = new WheelEvent('wheel', { ...init, bubbles: true, cancelable: true })
      await act(async () => {
        row('Zoom')?.dispatchEvent(event)
      })
      // Not cancelled: the browser scrolls the menu.
      if (!init.ctrlKey) expect(event.defaultPrevented).toBe(false)
    }
    expect(reached).toBe(0)
    expect(world()).toBe(before)
    expect(zoomShown()).toBe('100%')
    // The menu scrolls past what fits.
    expect(menu()?.style.overflowY).toBe('auto')
  })
})
