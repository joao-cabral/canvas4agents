import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { StudioApi, StudioProject } from '../api.js'
import { CanvasCard, type CardTarget, cardStatus, timeAgo } from './canvas-card.js'
import { memoryStudioApi } from './memory-api.js'
import { StudioApp } from './studio-app.js'

// The MCP App's card in a chat: a piece of the canvas whose pills say the file, the count and what
// the agent did, and whose artboards open the Studio on themselves.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const NOW = Date.now()

function seed(files = 1) {
  return memoryStudioApi({
    projects: [
      {
        key: 'shop',
        name: 'Shop',
        files: Array.from({ length: files }, (_, index) => ({
          name: ['Papelaria', 'Landing', 'E-mails'][index] ?? `File ${index}`,
          artboards: [
            { id: `home${index || ''}`, name: 'Home', html: '<h1>Home</h1>', width: 1280 },
            { id: `pricing${index || ''}`, name: 'Pricing', html: '<h1>Pricing</h1>', width: 1280 },
          ],
        })),
      },
    ],
  })
}

/** The memory API, with what the server adds for the card (edits, agent, comments). */
function withServerFields(api: StudioApi, extra: Partial<StudioProject>): StudioApi {
  return {
    ...api,
    async state(...args) {
      const state = await api.state(...args)
      return {
        ...state,
        projects: state.projects.map((project) => ({
          ...project,
          artboards: project.artboards.map((artboard, index) => ({
            ...artboard,
            updatedAt: NOW - (index === 1 ? 120_000 : 86_400_000),
            editedBy: 'agent' as const,
          })),
          ...extra,
        })),
      }
    },
  }
}

async function until(check: () => boolean, ms = 3000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for the card')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

const pill = (place: string) =>
  document.querySelector<HTMLElement>(`.c4a-card-pill[data-place="${place}"]`)
const board = (id: string) =>
  document.querySelector<HTMLButtonElement>(`.c4a-card-board[data-artboard="${id}"]`)

describe('CanvasCard', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(() => {
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    document.body.innerHTML = ''
  })

  test('one file: its name and count; the last edit; a click opens the Studio on the artboard', async () => {
    const opened: CardTarget[] = []
    const api = withServerFields(seed(), { openComments: 2 })
    await act(async () =>
      root.render(<CanvasCard api={api} onOpen={(target) => opened.push(target)} project="shop" />),
    )
    await until(() => Boolean(board('pricing')))
    // One file: a name, not a menu.
    expect(pill('top-start')?.querySelector('button')).toBeNull()
    expect(pill('top-start')?.textContent).toContain('Papelaria')
    expect(pill('top-start')?.textContent).toContain('2 artboards')
    // The artboard edited last, and the open comments.
    expect(pill('bottom-start')?.textContent).toContain('Agent edited Pricing · 2 min ago')
    expect(pill('bottom-start')?.textContent).toContain('2 open comments')
    expect(board('pricing')?.hasAttribute('data-latest')).toBe(true)
    // Keyboard reachable: real buttons with a name.
    expect(board('home')?.getAttribute('aria-label')).toBe('Open Home in the Studio')

    await act(async () => board('home')?.click())
    await act(async () => pill('top-end')?.click())
    const file = opened[0]?.file
    expect(file).toBeTruthy()
    expect(opened).toEqual([{ file, artboard: 'home' }, { file }])
  })

  test('several files: a menu of them, and the agent at work', async () => {
    const api = withServerFields(seed(3), { agent: { busy: true, writing: 'Checkout' } })
    await act(async () => root.render(<CanvasCard api={api} onOpen={() => {}} project="shop" />))
    await until(() => Boolean(board('home')))
    const trigger = pill('top-start')?.querySelector<HTMLButtonElement>('button[aria-haspopup]')
    expect(trigger).toBeTruthy()
    await act(async () => trigger?.click())
    const items = [...document.querySelectorAll('[role="menu"] .c4a-menu-item')].map(
      (item) => item.textContent,
    )
    expect(items).toEqual(['Papelaria2', 'Landing2', 'E-mails2'])
    expect(pill('bottom-start')?.textContent).toContain('Agent is writing Checkout…')
    expect(pill('bottom-start')?.querySelector('[data-busy]')).toBeTruthy()
  })

  test('rows stack from the latest one, columns line up, and the rest show as "+n rows"', async () => {
    const base = memoryStudioApi({
      projects: [
        {
          key: 'shop',
          name: 'Shop',
          files: [
            {
              name: 'Main',
              artboards: ['a', 'b', 'a2', 'a3'].map((id) => ({
                id,
                name: id.toUpperCase(),
                html: `<h1>${id}</h1>`,
                width: 1280,
              })),
            },
          ],
        },
      ],
    })
    const rows: Record<string, { row?: string; column?: number }> = {
      a2: { row: 'Row 2', column: 2 },
      a3: { row: 'Row 3', column: 2 },
    }
    const api: StudioApi = {
      ...base,
      async state(...args) {
        const state = await base.state(...args)
        return {
          ...state,
          projects: state.projects.map((project) => ({
            ...project,
            artboards: project.artboards.map((artboard) => ({
              ...artboard,
              ...rows[artboard.id],
            })),
          })),
        }
      },
    }
    const opened: CardTarget[] = []
    await act(async () =>
      root.render(<CanvasCard api={api} onOpen={(target) => opened.push(target)} project="shop" />),
    )
    await until(() => Boolean(board('a3')))
    // The artboard made last is in row 3: rows 2 and 3 show, A3 right under A2.
    const a2 = board('a2') as HTMLElement
    const a3 = board('a3') as HTMLElement
    expect(a3.style.left).toBe(a2.style.left)
    expect(Number.parseFloat(a3.style.top)).toBeGreaterThan(Number.parseFloat(a2.style.top))
    expect(board('a')).toBeNull()
    expect(pill('bottom-end')?.textContent).toBe('+1 row')
    await act(async () => pill('bottom-end')?.click())
    expect(opened).toHaveLength(1)
  })

  test('the status pill, short in a narrow chat', () => {
    const artboards = [
      { id: 'home', name: 'Home', version: '1', createdAt: 0, updatedAt: NOW - 60_000 },
      {
        id: 'about',
        name: 'About',
        version: '1',
        createdAt: 0,
        updatedAt: NOW - 3_600_000,
        editedBy: 'agent' as const,
      },
    ]
    expect(cardStatus({ artboards }, NOW, false)).toEqual({
      text: 'Edited Home · 1 min ago',
      agent: false,
      busy: false,
    })
    expect(cardStatus({ artboards }, NOW, true)?.text).toBe('Home · 1 min ago')
    expect(cardStatus({ artboards, agent: { busy: true } }, NOW, true)?.text).toBe('Working…')
    expect(cardStatus({ artboards: [] }, NOW, false)).toBeUndefined()
    expect(timeAgo(NOW - 10_000, NOW)).toBe('just now')
    expect(timeAgo(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago')
    expect(timeAgo(NOW - 2 * 86_400_000, NOW)).toBe('2 d ago')
  })
})

describe('StudioApp opened from the card', () => {
  test('selects the artboard it was opened on', async () => {
    const original = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      #callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.#callback = callback
      }
      observe() {
        const entry = { contentRect: { width: 900, height: 700 } } as ResizeObserverEntry
        queueMicrotask(() => this.#callback([entry], this as unknown as ResizeObserver))
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    await act(async () =>
      root.render(<StudioApp api={seed()} artboard="pricing" pollInterval={20} project="shop" />),
    )
    await until(() =>
      Boolean(document.querySelector('[data-selected]')?.closest('[data-artboard-id="pricing"]')),
    )
    act(() => root.unmount())
    container.remove()
    globalThis.ResizeObserver = original
  })
})
