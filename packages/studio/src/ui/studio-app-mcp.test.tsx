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
import { type McpHostApp, mcpHostAdapter } from './mcp-host.js'
import { StudioApp } from './studio-app.js'

// The Studio as an MCP App: the same StudioApp, on the server's backend through the host's tool
// calls, with the chat as its host. It must show the project, leave the sandbox's address alone,
// and turn "Chat" into a message the person allows, or hide it where the host takes no notes.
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

  test('shows the project through the host, and sends "Chat" as a message', async () => {
    const { app, messages } = fakeHost({ message: { text: {} }, updateModelContext: {} })
    const host = mcpHostAdapter(app, { hostName: 'Claude', batchDelay: 10 })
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
    expect(location.pathname + location.search).toBe('/chat')

    const chat = buttons('Chat')
    expect(chat.length).toBeGreaterThan(0)
    await act(async () => chat[0]?.click())
    await until(() => status().includes('Sent Home to the chat'))
    expect(messages).toHaveLength(1)
    expect(messages[0]).toContain('artboard "Home"')
    expect(messages[0]).toContain('canvas_describe')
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
    expect(buttons('Delete').length).toBeGreaterThan(0)
  })
})
