import { App } from '@modelcontextprotocol/ext-apps'
import { AppBridge } from '@modelcontextprotocol/ext-apps/app-bridge'
import { afterEach, describe, expect, test } from 'vitest'
import { mcpStudioApi } from './mcp-api.js'
import { mcpHostAdapter } from './mcp-host.js'
import {
  createPageZoomRelay,
  isJsonRpc,
  type PageZoomRelay,
  scaleHostContext,
  scaleViewSize,
} from './page-zoom-relay.js'

// In a host that zooms the whole page, the MCP App View runs one frame deeper, inside the page
// zoom shell. The App must still reach the host as if the shell were not there (tool calls,
// messages, context, downloads, display modes), and the sizes must stay right: the host measures
// in the shell's px, the View in px `zoom` times as many.

type Json = Record<string, unknown>
type Transport = {
  onmessage?: (message: never) => void
  onclose?: () => void
  onerror?: (error: Error) => void
  start(): Promise<void>
  send(message: Json): Promise<void>
  close(): Promise<void>
}

/** One end of a postMessage line: what it sends goes to `out` a task later, as a copy. */
function end(out: (message: Json) => void): Transport & { deliver(message: Json): void } {
  const transport = {
    onmessage: undefined as ((message: Json) => void) | undefined,
    async start() {},
    async send(message: Json) {
      const copy = structuredClone(message)
      setTimeout(() => out(copy), 0)
    },
    async close() {},
    deliver(message: Json) {
      transport.onmessage?.(structuredClone(message))
    },
  }
  return transport as never
}

describe('sizes', () => {
  test("the host's sizes are multiplied by the zoom for the View", () => {
    const context = {
      theme: 'dark',
      containerDimensions: { height: 600, maxWidth: 800 },
      safeAreaInsets: { top: 10, right: 0, bottom: 20, left: 0 },
    }
    expect(scaleHostContext(context, 1.25)).toEqual({
      theme: 'dark',
      containerDimensions: { height: 750, maxWidth: 1000 },
      safeAreaInsets: { top: 12.5, right: 0, bottom: 25, left: 0 },
    })
    expect(scaleHostContext(context, 1)).toBe(context)
  })

  test("the View's size is divided by the zoom for the host, whole px up", () => {
    expect(scaleViewSize({ width: 1000, height: 401 }, 2)).toEqual({ width: 500, height: 201 })
  })

  test('only JSON-RPC is relayed', () => {
    expect(isJsonRpc({ jsonrpc: '2.0', method: 'x' })).toBe(true)
    expect(isJsonRpc({ c4aPageZoom: 'connect' })).toBe(false)
    expect(isJsonRpc('hi')).toBe(false)
  })
})

describe('an App through the relay', () => {
  let app: App | undefined
  afterEach(async () => {
    await app?.close().catch(() => {})
    app = undefined
  })

  async function connect(zoom: { value: number }) {
    const toolCalls: Json[] = []
    const messages: string[] = []
    const contexts: unknown[] = []
    const downloads: unknown[] = []
    const sizes: { width?: number; height?: number }[] = []
    const modes: string[] = []
    const heldForFrame: Json[] = []

    let relay: PageZoomRelay | undefined
    const appEnd = end((message) => {
      if (relay?.fromFrame(message)) relay.frameReady()
    })
    const hostEnd = end((message) => relay?.fromHost(message))
    relay = createPageZoomRelay({
      toHost: (message) => hostEnd.deliver(message),
      toFrame: (message) => {
        heldForFrame.push(message)
        appEnd.deliver(message)
      },
      zoom: () => zoom.value,
    })

    const bridge = new AppBridge(
      null,
      { name: 'Test host', version: '1.0.0' },
      {
        serverTools: {},
        message: { text: {} },
        updateModelContext: { text: {} },
        downloadFile: {},
        openLinks: {},
      },
      {
        hostContext: {
          theme: 'light',
          displayMode: 'inline',
          availableDisplayModes: ['inline', 'fullscreen'],
          containerDimensions: { height: 600, maxWidth: 800 },
          safeAreaInsets: { top: 8, right: 0, bottom: 0, left: 0 },
        },
      },
    )
    bridge.oncalltool = async (params) => {
      toolCalls.push(params as Json)
      return {
        content: [{ type: 'text', text: 'ok' }],
        structuredContent: { projects: [], hubPort: 4000 },
      }
    }
    bridge.onmessage = async (params) => {
      messages.push(params.content.map((block) => (block as { text: string }).text).join(''))
      return {}
    }
    bridge.onupdatemodelcontext = async (params) => {
      contexts.push(params)
      return {}
    }
    bridge.ondownloadfile = async (params) => {
      downloads.push(params)
      return {}
    }
    bridge.onrequestdisplaymode = async (params) => {
      modes.push(params.mode)
      return { mode: params.mode }
    }
    bridge.onsizechange = (params) => sizes.push(params)
    await bridge.connect(hostEnd as never)

    app = new App({ name: 'View', version: '1.0.0' }, {}, { autoResize: false })
    await app.connect(appEnd as never)
    return { app, bridge, relay, toolCalls, messages, contexts, downloads, sizes, modes }
  }

  test('tool calls, messages, context, downloads and display modes reach the host', async () => {
    const zoom = { value: 1 }
    const { app, toolCalls, messages, contexts, downloads, modes } = await connect(zoom)

    const api = mcpStudioApi(app)
    const state = await api.state('site', null)
    expect(toolCalls[0]).toMatchObject({
      name: 'canvas_studio',
      arguments: { op: 'state', project: 'site' },
    })
    expect(state).toEqual({ projects: [], hubPort: null })

    const host = mcpHostAdapter(app, { batchDelay: 0, contextDelay: 0 })
    expect(host.features).toEqual({ message: true, context: true, download: true, links: true })
    const sent = await host.post({
      type: 'comment',
      project: 'site',
      note: { title: 'Comment', text: 'Make the title bigger' },
    } as never)
    expect(sent).toBe(true)
    expect(messages).toEqual(['Make the title bigger'])

    host.post({
      type: 'selection',
      project: 'site',
      artboard: 'home',
      note: { text: 'h1' },
    } as never)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(contexts).toHaveLength(1)

    await host.download?.('page.png', new Blob(['x'], { type: 'image/png' }))
    expect(downloads).toHaveLength(1)

    expect(await app.requestDisplayMode({ mode: 'fullscreen' })).toEqual({ mode: 'fullscreen' })
    expect(modes).toEqual(['fullscreen'])
    host.dispose()
  })

  test("the View gets the host's sizes at the zoom, and again when it changes", async () => {
    const zoom = { value: 1.25 }
    const { app, bridge, relay } = await connect(zoom)
    expect(app.getHostContext()).toMatchObject({
      theme: 'light',
      containerDimensions: { height: 750, maxWidth: 1000 },
      safeAreaInsets: { top: 10 },
    })

    const changes: unknown[] = []
    app.onhostcontextchanged = (changed) => changes.push(changed)
    bridge.setHostContext({
      theme: 'dark',
      displayMode: 'fullscreen',
      containerDimensions: { height: 900, width: 700 },
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(app.getHostContext()).toMatchObject({
      theme: 'dark',
      displayMode: 'fullscreen',
      containerDimensions: { height: 1125, width: 875 },
    })

    zoom.value = 2
    relay.zoomChanged()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(app.getHostContext()).toMatchObject({
      theme: 'dark',
      containerDimensions: { height: 1800, width: 1400 },
      safeAreaInsets: { top: 16 },
    })
    expect(changes).toHaveLength(2)
  })

  test("the host gets the View's size at the zoom, and again when it changes", async () => {
    const zoom = { value: 2 }
    const { app, relay, sizes } = await connect(zoom)
    await app.sendSizeChanged({ width: 1000, height: 640 })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(sizes.at(-1)).toEqual({ width: 500, height: 320 })

    zoom.value = 1
    relay.zoomChanged()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(sizes.at(-1)).toEqual({ width: 1000, height: 640 })
  })

  test("the host's messages wait until the View is ready", () => {
    const delivered: Json[] = []
    const relay = createPageZoomRelay({
      toHost: () => {},
      toFrame: (message) => delivered.push(message),
      zoom: () => 1,
    })
    relay.fromHost({ jsonrpc: '2.0', method: 'ui/notifications/tool-input', params: {} })
    expect(delivered).toEqual([])
    relay.frameReady()
    expect(delivered).toHaveLength(1)
    expect(relay.fromHost({ c4aPageZoom: 'connect' })).toBe(false)
  })
})
