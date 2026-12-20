/// <reference types="node" />
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Workspace } from '@canvas4agents/workspace'
import { ActivityHub } from 'canvas4agents/agent'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { createStudioBackend, type StudioBackend, StudioError } from '../server/backend.js'
import { mcpStudioApi } from './mcp-api.js'
import { type McpHostAdapter, type McpHostApp, mcpHostAdapter } from './mcp-host.js'
import { StudioApp } from './studio-app.js'

// The Studio as an MCP App: the same StudioApp, on the server's backend through the host's tool
// calls, with the chat as its host. It must show the project, leave the sandbox's address alone,
// and turn "Chat" into a message the person writes and allows (never the bare selection), or hide
// it where the host takes no notes.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

let dir: string
let backend: StudioBackend
let project: string

/** A host: tool calls reach the backend as `@canvas4agents/mcp` runs `canvas_studio`. */
function fakeHost(capabilities: ReturnType<McpHostApp['getHostCapabilities']>) {
  const messages: string[] = []
  const app = {
    async callServerTool(params: { name: string; arguments?: Record<string, unknown> }) {
      const { op, ...args } = params.arguments ?? {}
      try {
        const result = await backend.run(String(op), args)
        return {
          structuredContent:
            result && typeof result === 'object' ? result : { result: result ?? null },
        }
      } catch (error) {
        const code = error instanceof StudioError ? error.code : 'server_error'
        return { structuredContent: { error: { code, message: String(error) } }, isError: true }
      }
    },
    getHostCapabilities: () => capabilities,
    async sendMessage(params: { content: { text: string }[] }) {
      messages.push(params.content.map((block) => block.text).join('\n'))
      return {}
    },
    updateModelContext: async () => ({}),
    downloadFile: async () => ({}),
    openLink: async () => ({}),
  }
  return { app, messages }
}

const shown = () =>
  [...document.querySelectorAll<HTMLElement>('.c4a-artboard[data-artboard-id]')].map(
    (element) => element.dataset.artboardId,
  )

async function until(check: () => boolean, ms = 4000) {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > ms) throw new Error('Timed out waiting for the Studio')
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }
}

const buttons = (text: string, scope: ParentNode = document) =>
  [...scope.querySelectorAll<HTMLButtonElement>('button')].filter(
    (element) => element.textContent?.trim() === text,
  )
const status = () => document.querySelector('.c4a-studio-status')?.textContent ?? ''
const field = () => document.querySelector<HTMLTextAreaElement>('.c4a-prompt textarea')
const sendButton = () => document.querySelector<HTMLButtonElement>('.c4a-prompt .c4a-send')
const type = (value: string) => {
  const element = field()
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  act(() => {
    if (!element) return
    setter?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const key = (name: string) =>
  act(() => {
    field()?.dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
    )
  })
const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })

describe('StudioApp in an MCP App', () => {
  let container: HTMLDivElement
  let root: Root
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'c4a-studio-mcp-'))
    const workspace = new Workspace()
    const site = workspace.open(path.join(dir, 'site'))
    const main = await site.createFile('Main')
    await main.create([
      { name: 'Home', html: '<h1>Home</h1>' },
      { name: 'About', html: '<h1>About</h1>' },
    ])
    await site.createFile('Pricing')
    project = site.key
    backend = createStudioBackend({ workspace, activity: new ActivityHub() })
    history.replaceState(null, '', '/chat')
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
  })
  afterEach(async () => {
    act(() => root.unmount())
    container.remove()
    await rm(dir, { recursive: true, force: true })
  })

  async function renderStudio(app: ReturnType<typeof fakeHost>['app'], host: McpHostAdapter) {
    await act(async () =>
      root.render(
        <StudioApp
          api={mcpStudioApi(app)}
          host={host}
          pollInterval={50}
          project={project}
          stills={false}
          syncAddress={false}
        />,
      ),
    )
    await until(() => shown().length === 2)
  }

  test('shows the project through the host; "Chat" asks what to do, then sends one message', async () => {
    const { app, messages } = fakeHost({ message: { text: {} }, updateModelContext: {} })
    const host = mcpHostAdapter(app, { hostName: 'Example Chat', batchDelay: 10 })
    await renderStudio(app, host)
    expect(location.pathname + location.search).toBe('/chat')

    const chat = buttons('Chat')
    expect(chat.length).toBeGreaterThan(0)
    await act(async () => chat[0]?.click())
    // A field opens on the artboard; nothing is sent yet, and an empty field sends nothing.
    expect(field()?.placeholder).toBe('Ask the agent about this… or type in Example Chat')
    expect(document.querySelector('.c4a-prompt')?.textContent).toContain('Home')
    expect(sendButton()?.disabled).toBe(true)
    type('   ')
    expect(sendButton()?.disabled).toBe(true)
    key('Enter')
    await wait(50)
    expect(messages).toEqual([])
    expect(field()).not.toBeNull()

    type('Make the title bolder')
    expect(sendButton()?.disabled).toBe(false)
    key('Enter')
    await until(() => status().includes('Sent Home to the chat'))
    expect(field()).toBeNull()
    await wait(50)
    expect(messages).toHaveLength(1)
    expect(messages[0]?.startsWith('Make the title bolder\n\n')).toBe(true)
    expect(messages[0]).toContain('artboard "Home"')
    expect(messages[0]).toContain('canvas_describe')
  })

  test('Escape closes the field and sends nothing', async () => {
    const { app, messages } = fakeHost({ message: { text: {} }, updateModelContext: {} })
    await renderStudio(app, mcpHostAdapter(app, { batchDelay: 10 }))
    await act(async () => buttons('Chat')[0]?.click())
    expect(field()?.placeholder).toBe('Ask the agent about this… or type in the chat')
    type('Make it red')
    key('Escape')
    expect(field()).toBeNull()
    await wait(50)
    expect(messages).toEqual([])
  })

  test('one field at a time: Chat again focuses it, elsewhere moves it, and closing gives the canvas back', async () => {
    const { app, messages } = fakeHost({ message: { text: {} }, updateModelContext: {} })
    await renderStudio(app, mcpHostAdapter(app, { batchDelay: 10 }))
    const chatOn = (id: string) =>
      document.querySelector<HTMLButtonElement>(
        `.c4a-artboard[data-artboard-id$="${id}"] .c4a-artboard-actions [aria-label="Chat"]`,
      )
    const prompts = () => document.querySelectorAll('.c4a-prompt')
    const canvas = () => document.querySelector<HTMLElement>('.c4a-root.c4a-canvas')
    const selected = () =>
      document.querySelector<HTMLElement>('.c4a-artboard[data-selected]')?.dataset.artboardId

    // A double click on Chat: one field, with the focus in it.
    await act(async () => {
      chatOn('home')?.click()
      chatOn('home')?.click()
    })
    expect(prompts()).toHaveLength(1)
    expect(document.activeElement).toBe(field())
    // Clicked again while the focus is elsewhere: still one, and it takes the focus back.
    await act(async () => chatOn('home')?.focus())
    await act(async () => chatOn('home')?.click())
    expect(prompts()).toHaveLength(1)
    expect(document.activeElement).toBe(field())

    // Chat on another artboard moves it there.
    await act(async () => chatOn('about')?.click())
    expect(prompts()).toHaveLength(1)
    expect(prompts()[0]?.textContent).toContain('About')
    expect(prompts()[0]?.textContent).not.toContain('Home')

    // The focus on the canvas: Escape closes the field before anything else.
    await act(async () => canvas()?.focus())
    await act(async () => {
      canvas()?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
      )
    })
    expect(prompts()).toHaveLength(0)

    // × closes it too, and the focus goes back to the canvas, not to the page.
    await act(async () => chatOn('home')?.click())
    await act(async () =>
      document.querySelector<HTMLButtonElement>('.c4a-prompt [aria-label="Close"]')?.click(),
    )
    expect(prompts()).toHaveLength(0)
    await act(async () => chatOn('home')?.click())
    key('Escape')
    expect(prompts()).toHaveLength(0)
    expect(document.activeElement).toBe(canvas())

    // The canvas works: a click selects, the wheel pans.
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          '.c4a-artboard[data-artboard-id$="about"] .c4a-artboard-name',
        )
        ?.click(),
    )
    expect(selected()).toMatch(/about$/)
    const world = () => document.querySelector<HTMLElement>('.c4a-world')?.style.transform
    const before = world()
    await act(async () => {
      document
        .querySelector('.c4a-viewport')
        ?.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }))
    })
    expect(world()).not.toBe(before)
    await wait(50)
    expect(messages).toEqual([])
  })

  test('hides the chat actions where the host takes no notes', async () => {
    const { app } = fakeHost({ downloadFile: {} })
    await act(async () =>
      root.render(
        <StudioApp
          api={mcpStudioApi(app)}
          host={mcpHostAdapter(app)}
          pollInterval={50}
          project={project}
          stills={false}
          syncAddress={false}
        />,
      ),
    )
    await until(() => shown().length === 2)
    expect(buttons('Chat')).toEqual([])
    expect(buttons('Design')).toEqual([])
    expect(document.querySelectorAll('[aria-label="More actions"]').length).toBeGreaterThan(0)
  })
})
