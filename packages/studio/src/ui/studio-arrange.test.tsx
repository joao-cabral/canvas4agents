import { layoutVersion } from 'canvas4agents/agent'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { StudioHostAdapter, StudioOutMessage } from '../api.js'
import { memoryStudioApi } from './memory-api.js'
import { StudioApp } from './studio-app.js'

// Arranging by hand: an artboard dragged by its name moves at once, is saved with the same
// version check as the agent's canvas_arrange, tells the agent's context, and ⌘Z puts it back.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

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
              { id: 'a', name: 'A', html: '<h1>A</h1>', width: 1500 },
              { id: 'b', name: 'B', html: '<h1>B</h1>', width: 1500 },
              { id: 'a2', name: 'A2', html: '<h1>A2</h1>', width: 1500, row: 'Row 2', column: 2 },
            ],
          },
        ],
      },
    ],
  })

const shown = () =>
  [...document.querySelectorAll<HTMLElement>('.c4a-artboard[data-artboard-id]')].map(
    (element) => element.dataset.artboardId,
  )

async function until(check: () => boolean | Promise<boolean>, ms = 3000) {
  const start = Date.now()
  while (!(await check())) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for the Studio')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

/** Screen px of a world point, from the world's transform (the viewport is at 0, 0 in jsdom). */
function screen(x: number, y: number) {
  const transform = document.querySelector<HTMLElement>('.c4a-world')?.style.transform ?? ''
  const [tx = 0, ty = 0, zoom = 1] = (transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number)
  return { x: tx + x * zoom, y: ty + y * zoom }
}

const pointer = (target: Element, type: string, at: { x: number; y: number }) =>
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: at.x,
        clientY: at.y,
        pointerId: 3,
        button: 0,
      }),
    )
  })

/** Drags an artboard by its name to a world point. */
function drag(id: string, x: number, y: number) {
  const name = document.querySelector(
    `.c4a-artboard[data-artboard-id="${id}"] .c4a-artboard-name`,
  ) as HTMLButtonElement
  pointer(name, 'pointerdown', screen(0, -30))
  pointer(name, 'pointermove', screen(x, y))
  pointer(name, 'pointerup', screen(x, y))
}

const key = (init: KeyboardEventInit) =>
  act(() => {
    document
      .querySelector('.c4a-root.c4a-canvas')
      ?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  })

describe('arranging in the Studio', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    history.replaceState(null, '', '/')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  test('a drop saves the move, tells the context, and ⌘Z / ⇧⌘Z undo and redo it', async () => {
    const api = seed()
    const order = async () =>
      (await api.state('demo')).projects[0]?.artboards.map((artboard) => artboard.id).join()
    const posted: StudioOutMessage[] = []
    const host: StudioHostAdapter = {
      post: (message) => {
        posted.push(message)
        return true
      },
    }
    await act(async () =>
      root.render(<StudioApp api={api} host={host} pollInterval={20} project="demo" />),
    )
    await until(() => shown().length === 4)
    const status = () => document.querySelector('.c4a-studio-status')?.textContent ?? ''

    // B onto the left half of A (A is at 1344, 1500 wide): B goes before A.
    drag('b', 1344 + 300, 300)
    // Shown at once, before the backend answers.
    expect(shown()).toEqual(['home', 'b', 'a', 'a2'])
    await until(async () => (await order()) === 'home,b,a,a2')
    await until(() => status().includes('Moved B'))
    const moved = posted.find((message) => message.type === 'move') as Record<string, unknown>
    expect(moved).toMatchObject({ artboard: 'main:b', place: 'row 1, column 2' })
    expect((moved.note as { text: string }).text).toContain('layoutVersion')

    key({ key: 'z', metaKey: true })
    await until(async () => (await order()) === 'home,a,b,a2')
    await until(() => status().includes('Undid the move of B'))
    expect(shown()).toEqual(['home', 'a', 'b', 'a2'])

    key({ key: 'z', metaKey: true, shiftKey: true })
    await until(async () => (await order()) === 'home,b,a,a2')
    await until(() => status().includes('Redid the move of B'))
  })

  test('a layout the agent changed meanwhile: nothing moves, and it says so', async () => {
    const api = seed()
    await act(async () => root.render(<StudioApp api={api} pollInterval={60_000} project="demo" />))
    await until(() => shown().length === 4)
    // The agent moves A2 to the end of row 1; this page still shows the old layout.
    const listed = (await api.state('demo')).projects[0]
    const file = listed?.file.key as string
    await api.arrange?.(
      file,
      [{ op: 'move', artboards: ['a2'], row: 1 }],
      layoutVersion(listed?.artboards ?? []),
    )
    drag('b', 1344 + 300, 300)
    const status = () => document.querySelector('.c4a-studio-status')?.textContent ?? ''
    await until(() => status().includes('The layout changed meanwhile'))
    // The page shows the file's layout: A2 in row 1, B where it was.
    expect(shown()).toEqual(['home', 'a', 'b', 'a2'])
    const saved = (await api.state('demo')).projects[0]?.artboards ?? []
    expect(saved.map((artboard) => `${artboard.id}${artboard.row ?? ''}`).join()).toBe(
      'home,a,b,a2',
    )
  })
})
