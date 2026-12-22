import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { StudioHostAdapter, StudioOutMessage } from '../api.js'
import { memoryStudioApi } from './memory-api.js'
import { StudioApp } from './studio-app.js'

// An artboard's header keeps what is used most (settings, Design, Chat) as buttons and puts
// Export and Delete in its "⋯" menu: Export's formats as a submenu, Delete only after a
// confirmation. A narrow header folds Design, Chat, Keep this and the findings into "⋯" too.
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
              {
                id: 'home',
                name: 'Home',
                html: '<h1>Home</h1>',
                group: 'Hero',
                findings: [
                  { rule: 'tiny-text', severity: 'error', message: 'Text under 12px', nodeId: '0' },
                ],
              },
              { id: 'about', name: 'About', html: '<h1>About</h1>', group: 'Hero' },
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

async function until(check: () => boolean, ms = 3000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for the Studio')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

const header = (id: string) =>
  document.querySelector<HTMLElement>(
    `.c4a-artboard[data-artboard-id="${id}"] .c4a-artboard-actions`,
  )
const more = (id = 'home') =>
  header(id)?.querySelector<HTMLButtonElement>('[aria-label="More actions"]') ?? null
const menu = () => document.querySelector<HTMLElement>('[role="menu"][aria-label="More actions"]')
const items = () =>
  [...(menu()?.querySelectorAll<HTMLButtonElement>('.c4a-menu-item') ?? [])].map((item) =>
    item.querySelector('.c4a-menu-label')?.textContent?.trim(),
  )
const item = (text: string) =>
  [...(menu()?.querySelectorAll<HTMLButtonElement>('.c4a-menu-item') ?? [])].find((element) =>
    element.textContent?.startsWith(text),
  )
const status = () => document.querySelector('.c4a-studio-status')?.textContent ?? ''

describe('the artboard header’s "⋯" menu', () => {
  let container: HTMLDivElement
  let root: Root
  let posted: StudioOutMessage[]
  let saved: string[]
  const host = (extra: Partial<StudioHostAdapter> = {}): StudioHostAdapter => ({
    post: (message) => {
      posted.push(message)
      return true
    },
    download: (name) => {
      saved.push(name)
    },
    ...extra,
  })
  beforeEach(() => {
    posted = []
    saved = []
    history.replaceState(null, '', '/')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    for (const style of document.querySelectorAll('style[data-test-fold]')) style.remove()
  })

  test('settings, Design and Chat stay buttons; Export and Delete are in "⋯"', async () => {
    await act(async () => root.render(<StudioApp api={seed()} host={host()} pollInterval={20} />))
    await until(() => shown().length === 2)
    const labels = [...(header('home')?.querySelectorAll('button') ?? [])].map(
      (button) => button.getAttribute('aria-label') ?? button.textContent,
    )
    expect(labels).toEqual([
      'Open settings',
      'Design check: 1 finding',
      'Design',
      'Keep this',
      'Chat',
      'More actions',
    ])
    expect(labels).not.toContain('Export')
    expect(labels).not.toContain('Delete')
    // Keep this and the findings fold first, Design and Chat last.
    const steps = [...(header('home')?.querySelectorAll<HTMLElement>('[data-c4a-fold]') ?? [])].map(
      (fold) => `${fold.dataset.c4aFoldName}:${fold.dataset.c4aFold}`,
    )
    expect(steps).toEqual(['findings:first', 'design:last', 'keep:first', 'chat:last'])

    expect(more()?.getAttribute('aria-haspopup')).toBe('menu')
    expect(more()?.getAttribute('aria-expanded')).toBe('false')
    await act(async () => more()?.click())
    expect(more()?.getAttribute('aria-expanded')).toBe('true')
    // With room for them, the header's own actions are not repeated in the menu.
    expect(items()).toEqual(['Export…', 'Delete…'])
    expect(document.activeElement).toBe(item('Export…'))
    // The arrows move through the rows, as in the other menus.
    await act(async () => {
      menu()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    })
    expect(document.activeElement).toBe(item('Delete…'))
    await act(async () => {
      menu()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(menu()).toBeNull()
  })

  test('Export… lists the formats, with a way back, and exports this artboard', async () => {
    await act(async () => root.render(<StudioApp api={seed()} host={host()} pollInterval={20} />))
    await until(() => shown().length === 2)
    await act(async () => more('about')?.click())
    await act(async () => item('Export…')?.click())
    expect(menu()?.textContent).toContain('This artboard (About)')
    expect(items()).toEqual(
      ['Export', 'PNG 2x', 'PNG 1x', 'SVG', 'PDF', 'HTML', 'Component code'].map((text) =>
        expect.stringContaining(text),
      ),
    )
    expect(document.activeElement).toBe(item('Export'))
    await act(async () => item('Export')?.click())
    expect(items()).toEqual(['Export…', 'Delete…'])
    await act(async () => item('Export…')?.click())
    await act(async () => item('HTML')?.click())
    expect(menu()).toBeNull()
    await until(() => saved.length === 1)
    expect(saved).toEqual(['hero-about.html'])
    await until(() => status().includes('Exported hero-about.html'))
  })

  test('Delete… asks first: Cancel keeps the artboard, Delete deletes it', async () => {
    await act(async () => root.render(<StudioApp api={seed()} host={host()} pollInterval={20} />))
    await until(() => shown().length === 2)
    await act(async () => more('about')?.click())
    await act(async () => item('Delete…')?.click())
    expect(shown()).toEqual(['home', 'about'])
    expect(menu()?.textContent).toContain('Delete About?')
    expect(items()).toEqual(['Cancel', 'Delete'])
    // The keyboard lands on Cancel, not on Delete.
    expect(document.activeElement).toBe(item('Cancel'))
    await act(async () => item('Cancel')?.click())
    expect(items()).toEqual(['Export…', 'Delete…'])
    expect(shown()).toEqual(['home', 'about'])

    await act(async () => item('Delete…')?.click())
    await act(async () => item('Delete')?.click())
    expect(menu()).toBeNull()
    await until(() => shown().join() === 'home')
    await until(() => status().includes('Deleted About'))
  })

  test('a narrow header folds Design, Chat, Keep this and the findings into "⋯"', async () => {
    // What the header's container query does under 260 px.
    const style = document.createElement('style')
    style.dataset.testFold = ''
    style.textContent = '.c4a-studio-fold { display: none; }'
    document.head.append(style)
    await act(async () =>
      root.render(
        <StudioApp api={seed()} host={host({ askInstruction: true })} pollInterval={20} />,
      ),
    )
    await until(() => shown().length === 2)
    await act(async () => more()?.click())
    expect(items()).toEqual([
      'Design check: 1 finding…',
      'Design…',
      'Keep this',
      'Chat',
      'Export…',
      'Delete…',
    ])

    await act(async () => item('Design…')?.click())
    await act(async () => item('Polish')?.click())
    expect(menu()).toBeNull()
    expect(posted.filter((message) => message.type === 'design').at(-1)).toMatchObject({
      command: 'polish',
      artboard: 'main:home',
    })

    await act(async () => more()?.click())
    await act(async () => item('Design check')?.click())
    expect(menu()?.textContent).toContain('Text under 12px')
    await act(async () => item('Ask the agent to fix them')?.click())
    expect(posted.filter((message) => message.type === 'design').at(-1)).toMatchObject({
      command: 'fix',
      artboard: 'main:home',
    })

    await act(async () => more()?.click())
    await act(async () => item('Keep this')?.click())
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Keep Home of Hero?')
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })

    // Chat from the menu opens the instruction field on the artboard, as its button does.
    await act(async () => more()?.click())
    await act(async () => item('Chat')?.click())
    expect(menu()).toBeNull()
    expect(document.querySelector('.c4a-prompt')?.textContent).toContain('Home')
    expect(posted.some((message) => message.type === 'artboard')).toBe(false)
  })
})
