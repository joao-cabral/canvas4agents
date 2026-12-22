// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mcpStudioApi } from '@canvas4agents/studio'
import { createStudioBackend } from '@canvas4agents/studio/server'
import { openProject, toolProject, Workspace } from '@canvas4agents/workspace'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import type { ClientCapabilities } from '@modelcontextprotocol/sdk/types.js'
import {
  apply,
  connectLiveSession,
  contentVersion,
  type LiveDocument,
  type LiveSession,
  read,
  type WebSocketLike,
} from 'canvas4agents/agent'
import { afterEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import {
  type CanvasAppOptions,
  MCP_APP_MIME_TYPE,
  MCP_APPS_EXTENSION,
  studioViewHtml,
  viewHash,
} from './app.js'
import { createDirectoryStore } from './directory-store.js'
import { type LiveHub, startLiveHub } from './live-hub.js'
import { createCanvasMcpServer } from './server.js'

const page = (title: string) =>
  `<!doctype html><html><head><title>T</title></head><body><h1 id="title">${title}</h1><p class="lead">Lead</p></body></html>`

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function tempDir() {
  const dir = await mkdtemp(join(tmpdir(), 'c4a-'))
  cleanups.push(() => rm(dir, { recursive: true, force: true }))
  return dir
}

async function waitFor(check: () => boolean | Promise<boolean>, ms = 2000) {
  const start = Date.now()
  while (!(await check())) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

describe('directory store', () => {
  it('lists, reads and writes files with a version check, atomically', async () => {
    const dir = await tempDir()
    await writeFile(join(dir, 'a.html'), page('Hello'))
    await writeFile(join(dir, 'notes.txt'), 'x')
    const store = createDirectoryStore(dir)

    const list = await store.list()
    expect(list).toEqual([
      {
        id: 'a.html',
        name: 'a.html',
        version: contentVersion(page('Hello')),
        editedBy: 'human',
        bytes: page('Hello').length,
      },
    ])

    const first = await read(store, 'a.html')
    if (!first.ok) throw new Error(first.message)
    const ok = await apply(
      store,
      'a.html',
      [{ op: 'setText', selector: '#title', content: 'Hi' }],
      {
        baseVersion: first.version,
      },
    )
    expect(ok).toMatchObject({ status: 'ok', changed: true })
    expect(await readFile(join(dir, 'a.html'), 'utf8')).toBe(page('Hi'))
    expect((await store.get('a.html'))?.editedBy).toBe('agent')
    expect((await readdir(dir)).sort()).toEqual(['a.html', 'notes.txt'])

    // Someone edits the file in a text editor: the old version conflicts.
    await writeFile(join(dir, 'a.html'), page('By hand'))
    const stale = await apply(store, 'a.html', [{ op: 'remove', selector: '.lead' }], {
      baseVersion: ok.status === 'ok' ? ok.version : '',
    })
    expect(stale).toMatchObject({ status: 'conflict', editedBy: 'human' })
    expect(await readFile(join(dir, 'a.html'), 'utf8')).toBe(page('By hand'))
  })

  it('refuses ids outside the folder', async () => {
    const dir = await tempDir()
    const store = createDirectoryStore(dir)
    expect(await store.get('../etc/passwd')).toBeUndefined()
    expect(await store.get('../x.html')).toBeUndefined()
  })
})

async function connectedMcp(options: Parameters<typeof createCanvasMcpServer>[0]) {
  const server = createCanvasMcpServer(options)
  const client = new Client({ name: 'test', version: '0.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  cleanups.push(() => client.close())
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = (await client.callTool({ name, arguments: args })) as {
      content: { type: string; text?: string; data?: string }[]
      isError?: boolean
    }
    return result
  }
  const callJson = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await call(name, args)
    return { ...JSON.parse(result.content[0]?.text ?? '{}'), isError: Boolean(result.isError) }
  }
  return { client, call, callJson }
}

describe('MCP server', () => {
  it('adds a notice to the next result that worked', async () => {
    const notices = ['Version 2 is available']
    const { call } = await connectedMcp({
      store: createDirectoryStore(await tempDir()),
      notice: () => notices.shift(),
    })
    const failed = await call('canvas_read', { id: 'nope.html' })
    expect(failed.isError).toBe(true)
    expect(failed.content).toHaveLength(1)
    expect((await call('canvas_list')).content.at(-1)?.text).toBe('Version 2 is available')
    expect((await call('canvas_list')).content).toHaveLength(1)
  })

  it('serves the design skill as a prompt, unless turned off', async () => {
    const { client } = await connectedMcp({ store: createDirectoryStore(await tempDir()) })
    const { prompts } = await client.listPrompts()
    expect(prompts).toEqual([
      expect.objectContaining({
        name: 'canvas4agents-design',
        description: expect.stringContaining('canvas4agents canvas'),
      }),
    ])
    const prompt = await client.getPrompt({ name: 'canvas4agents-design' })
    const text = (prompt.messages[0]?.content as { text?: string } | undefined)?.text ?? ''
    expect(text).toContain('# Designing on the canvas4agents canvas')
    expect(text).toContain('# Adapter: canvas4agents')
    expect(text).not.toContain('name: canvas4agents-design')
    await expect(client.getPrompt({ name: 'other' })).rejects.toThrow()

    const plain = await connectedMcp({
      store: createDirectoryStore(await tempDir()),
      skillPrompt: false,
    })
    await expect(plain.client.listPrompts()).rejects.toThrow()
  })

  it('lists, describes, applies and reports conflicts over a folder', async () => {
    const dir = await tempDir()
    await writeFile(join(dir, 'a.html'), page('Hello'))
    const { client, call, callJson } = await connectedMcp({ store: createDirectoryStore(dir) })

    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort()
    expect(tools).toEqual([
      'canvas_apply',
      'canvas_capture',
      'canvas_comments',
      'canvas_components',
      'canvas_describe',
      'canvas_list',
      'canvas_read',
      'canvas_reply_comment',
    ])
    const capture = await call('canvas_capture', { id: 'a.html' })
    expect(capture.isError).toBe(true)

    const { files } = await callJson('canvas_list')
    const documents = files[0].artboards
    expect(documents[0].id).toBe('a.html')

    const described = await call('canvas_describe', { id: 'a.html' })
    const text = described.content[0]?.text ?? ''
    expect(text).toContain(`version: ${contentVersion(page('Hello'))}`)
    expect(text).toContain('[0] h1#title "Hello"')

    const applied = await callJson('canvas_apply', {
      id: 'a.html',
      baseVersion: documents[0].version,
      operations: [{ op: 'setText', nodeId: '0', content: 'New title' }],
    })
    expect(applied).toMatchObject({ status: 'ok', changed: true, isError: false })

    const conflict = await callJson('canvas_apply', {
      id: 'a.html',
      baseVersion: documents[0].version,
      operations: [{ op: 'remove', selector: '.lead' }],
    })
    expect(conflict).toMatchObject({ status: 'conflict', editedBy: 'agent', isError: true })

    const ambiguous = await callJson('canvas_apply', {
      id: 'a.html',
      baseVersion: applied.version,
      operations: [{ op: 'remove', selector: 'h1, p' }],
    })
    expect(ambiguous).toMatchObject({ status: 'error', code: 'ambiguous', found: 2 })
  })
})

describe('live session', () => {
  async function liveSetup() {
    const hub = await startLiveHub({ port: 0, timeoutMs: 2000 })
    cleanups.push(() => hub.close())
    const documents = new Map<string, LiveDocument>([
      [
        'art-1',
        {
          id: 'art-1',
          name: 'One',
          html: page('Hello'),
          version: contentVersion(page('Hello')),
          editedBy: 'human',
        },
      ],
    ])
    const replies: string[] = []
    const session: LiveSession = connectLiveSession({
      url: `ws://127.0.0.1:${hub.port}`,
      reconnectMs: 0,
      WebSocket: WebSocket as unknown as new (url: string) => WebSocketLike,
      source: {
        documents: () => [...documents.values()],
        write: async (id, html, baseVersion) => {
          const current = documents.get(id)
          if (!current) return { ok: false }
          if (current.version !== baseVersion) return { ok: false, current }
          const version = contentVersion(html)
          documents.set(id, { ...current, html, version, editedBy: 'agent' })
          return { ok: true, version }
        },
        capture: async () => ({ data: 'aGk=', mimeType: 'image/png', width: 2, height: 1 }),
        comments: () => [
          {
            id: 'c1',
            documentId: 'art-1',
            nodeId: '0',
            target: { tag: 'h1', text: 'Hello' },
            body: 'Make it shorter',
            authorName: 'You',
            createdAt: '2026-01-01T00:00:00.000Z',
            resolved: false,
            replies: replies.map((body) => ({
              author: 'assistant' as const,
              authorName: null,
              body,
            })),
          },
        ],
        replyComment: async (commentId, body) => {
          if (commentId !== 'c1') return false
          replies.push(body)
          return true
        },
      },
    })
    cleanups.push(() => session.close())
    await waitFor(async () => (await hub.list()).length === 1)
    /** A person edits in the browser: the editor publishes the new HTML. */
    const handEdit = (html: string) => {
      const current = documents.get('art-1') as LiveDocument
      documents.set('art-1', { ...current, html, version: contentVersion(html), editedBy: 'human' })
      session.publish()
    }
    return { hub, documents, handEdit }
  }

  it('reads what the editor published and writes through its compare-and-set', async () => {
    const { hub, documents, handEdit } = await liveSetup()
    const first = await read(hub, 'art-1')
    if (!first.ok) throw new Error(first.message)
    expect(first).toMatchObject({ name: 'One', editedBy: 'human' })

    const result = await apply(
      hub,
      'art-1',
      [{ op: 'setText', selector: '#title', content: 'Agent' }],
      {
        baseVersion: first.version,
      },
    )
    expect(result).toMatchObject({ status: 'ok' })
    expect(documents.get('art-1')?.html).toBe(page('Agent'))
    expect((await hub.get('art-1'))?.editedBy).toBe('agent')

    // The person edits the lead by hand; the agent's next write from the old version conflicts...
    handEdit(page('Agent').replace('Lead', 'Lead by hand'))
    const agentVersion = result.status === 'ok' ? result.version : ''
    const stale = await apply(hub, 'art-1', [{ op: 'remove', selector: '#title' }], {
      baseVersion: agentVersion,
    })
    expect(stale).toMatchObject({ status: 'conflict', editedBy: 'human' })
    expect(documents.get('art-1')?.html).toContain('Lead by hand')

    // ...even before the editor's new snapshot reached the server (the editor checks).
    await waitFor(async () => (await hub.get('art-1'))?.html.includes('Lead by hand') ?? false)
    const fresh = await read(hub, 'art-1')
    if (!fresh.ok) throw new Error(fresh.message)
    const retried = await apply(
      hub,
      'art-1',
      [{ op: 'setText', selector: '#title', content: 'Again' }],
      {
        baseVersion: fresh.version,
      },
    )
    expect(retried).toMatchObject({ status: 'ok' })
    expect(documents.get('art-1')?.html).toContain('Lead by hand')
    expect(documents.get('art-1')?.html).toContain('>Again<')
  })

  it('detects a hand edit the server has not seen yet', async () => {
    const { hub, documents } = await liveSetup()
    const first = await read(hub, 'art-1')
    if (!first.ok) throw new Error(first.message)
    // Edited in the editor without publishing (e.g. the snapshot is still on its way).
    const html = page('Typed just now')
    documents.set('art-1', {
      ...(documents.get('art-1') as LiveDocument),
      html,
      version: contentVersion(html),
    })
    const result = await apply(hub, 'art-1', [{ op: 'remove', selector: '.lead' }], {
      baseVersion: first.version,
    })
    expect(result).toMatchObject({ status: 'conflict', currentVersion: contentVersion(html) })
    expect(documents.get('art-1')?.html).toBe(html)
  })

  it('serves capture and comments as MCP tools', async () => {
    const { hub } = await liveSetup()
    const { client, call, callJson } = await connectedMcp({ live: hub })
    const tools = (await client.listTools()).tools.map((tool) => tool.name)
    expect(tools).toEqual(
      expect.arrayContaining(['canvas_capture', 'canvas_comments', 'canvas_reply_comment']),
    )
    expect(tools).not.toContain('canvas_create')

    const capture = await call('canvas_capture', { id: 'art-1' })
    expect(capture.content[0]).toMatchObject({ type: 'image', data: 'aGk=', mimeType: 'image/png' })

    const { comments } = await callJson('canvas_comments')
    expect(comments[0]).toMatchObject({
      artboard: 'art-1',
      id: 'c1',
      nodeId: '0',
      body: 'Make it shorter',
    })
    const replied = await call('canvas_reply_comment', { commentId: 'c1', body: 'Done' })
    expect(replied.content[0]?.text).toContain('Replied')
    await waitFor(() => hub.comments()[0]?.replies.length === 1)
  })

  it('tells the agent to open the editor when none is connected', async () => {
    const hub: LiveHub = await startLiveHub({ port: 0 })
    cleanups.push(() => hub.close())
    const { callJson } = await connectedMcp({ live: hub })
    const result = await callJson('canvas_list')
    expect(result.isError).toBe(true)
    expect(result.error).toContain('No editor is connected')
  })

  it('refuses page origins that are not local', async () => {
    const hub = await startLiveHub({ port: 0 })
    cleanups.push(() => hub.close())
    const socket = new WebSocket(`ws://127.0.0.1:${hub.port}`, { origin: 'https://example.com' })
    const outcome = await new Promise<string>((resolve) => {
      socket.on('open', () => resolve('open'))
      socket.on('error', () => resolve('refused'))
    })
    expect(outcome).toBe('refused')
  })
})

describe('project with a live editor', () => {
  // The editor is the source of truth for the file it shows; a write must also reach the file on
  // disk (the editor may close before it saves), and a capture of another file opens it first.
  it('writes through the editor and to disk, and opens the editor on another file to capture', async () => {
    const directory = await tempDir()
    const project = await openProject(directory)
    const main = project.files()[0]
    if (!main) throw new Error('no file')
    const [home] = await main.create([{ name: 'Home', html: page('Hello') }])
    const landing = await project.createFile('Landing')
    const [hero] = await landing.create([{ name: 'Hero', html: page('Hero') }])
    if (!home || !hero) throw new Error('no artboards')

    const hub = await startLiveHub({ port: 0, timeoutMs: 2000 })
    cleanups.push(() => hub.close())
    const documents = new Map<string, LiveDocument>([
      [
        `main/${home.id}`,
        {
          id: home.id,
          collection: 'main',
          html: page('Hello'),
          version: contentVersion(page('Hello')),
          editedBy: 'human',
        },
      ],
    ])
    let shown = 'main'
    const captured: string[] = []
    const session = connectLiveSession({
      url: `ws://127.0.0.1:${hub.port}`,
      reconnectMs: 0,
      WebSocket: WebSocket as unknown as new (url: string) => WebSocketLike,
      source: {
        shown: () => shown,
        documents: () =>
          [...documents.values()].filter((document) => document.collection === shown),
        write: async (id, html, baseVersion, target) => {
          const key = `${target?.collection ?? ''}/${id}`
          const current = documents.get(key)
          if (!current) return { ok: false }
          if (current.version !== baseVersion) return { ok: false, current }
          const version = contentVersion(html)
          documents.set(key, { ...current, html, version, editedBy: 'agent' })
          return { ok: true, version }
        },
        capture: async (id, options) => {
          captured.push(`${options.collection}/${id}`)
          return { data: 'aGk=', mimeType: 'image/png', width: 2, height: 1 }
        },
      },
    })
    cleanups.push(() => session.close())
    await waitFor(async () => (await hub.list()).length === 1)

    const opened: string[] = []
    const { call, callJson } = await connectedMcp({
      project: toolProject(project),
      live: hub,
      hooks: {
        openEditor: async (file) => {
          opened.push(file.slug)
          shown = file.slug
          documents.set(`landing/${hero.id}`, {
            id: hero.id,
            collection: 'landing',
            html: page('Hero'),
            version: contentVersion(page('Hero')),
            editedBy: 'human',
          })
          session.publish()
        },
      },
      tools: { openTimeoutMs: 3000 },
    })

    const list = await callJson('canvas_list')
    expect(list.editor).toBe('open on the file "Main"')
    expect(list.defaultFile).toBe('main')

    // A hand edit only the editor has: the agent reads it from the editor, not the file.
    const edited = page('Edited by hand')
    documents.set(`main/${home.id}`, {
      ...(documents.get(`main/${home.id}`) as LiveDocument),
      html: edited,
      version: contentVersion(edited),
    })
    session.publish()
    await waitFor(async () => (await hub.get(`main:${home.id}`))?.html === edited)
    const read = await callJson('canvas_read', { id: `main:${home.id}` })
    expect(read.html).toBe(edited)

    const applied = await callJson('canvas_apply', {
      id: home.id,
      baseVersion: read.version,
      operations: [{ op: 'setText', selector: '#title', content: 'Agent' }],
    })
    expect(applied).toMatchObject({ status: 'ok', isError: false })
    expect(documents.get(`main/${home.id}`)?.html).toContain('>Agent<')
    expect(await readFile(join(main.root, `${home.id}.html`), 'utf8')).toContain('>Agent<')

    const capture = await call('canvas_capture', { id: `landing:${hero.id}` })
    expect(capture.content[0]).toMatchObject({ type: 'image' })
    expect(opened).toEqual(['landing'])
    expect(captured).toEqual([`landing/${hero.id}`])
  })
})

// The Studio as an MCP App: only clients that show apps see it, the View's resource says what it
// may load, and the app-only tool answers the Studio's ops as values or coded errors.
describe('Studio app (MCP Apps)', () => {
  const APPS = { extensions: { [MCP_APPS_EXTENSION]: { mimeTypes: [MCP_APP_MIME_TYPE] } } }
  const VIEW = '<!doctype html><html><head><title>Studio</title></head><body></body></html>'

  async function appServer(
    options: {
      apps?: boolean
      viewFirst?: boolean
      onCreate?: boolean
      onClient?: CanvasAppOptions['onClient']
      openEditor?: () => Promise<void>
    } = {},
  ) {
    const dir = await tempDir()
    const workspace = new Workspace()
    const opened = workspace.open(dir)
    const main = await opened.createFile('Main')
    await main.create([{ name: 'Home', html: '<h1>Home</h1>' }])
    await opened.createFile('Pricing')
    let reads = 0
    const server = createCanvasMcpServer({
      project: toolProject(opened),
      projectKey: opened.key,
      ...(options.openEditor ? { hooks: { openEditor: options.openEditor } } : {}),
      version: '9.9.9',
      app: {
        backend: createStudioBackend({ workspace }),
        projectKey: opened.key,
        projectDirectory: dir,
        html: () => {
          reads++
          return VIEW
        },
        domains: ['https://cdn.example.com'],
        ...(options.onClient ? { onClient: options.onClient } : {}),
        ...(options.onCreate === false ? { onCreate: false } : {}),
      },
    })
    const client = new Client(
      { name: 'test', version: '0.0.0' },
      options.apps ? { capabilities: APPS as ClientCapabilities } : {},
    )
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
    cleanups.push(() => client.close())
    const studio = async (args: Record<string, unknown>) =>
      (await client.callTool({ name: 'canvas_studio', arguments: args })) as {
        content: { type: string; text: string }[]
        structuredContent?: Record<string, unknown>
        isError?: boolean
      }
    return { client, dir, key: opened.key, file: main.key, studio, reads: () => reads }
  }

  const names = (tools: { name: string }[]) => tools.map((tool) => tool.name)

  // The View's StudioApi is these tool calls: the Studio in a chat must read, save (with the
  // version check), and get the server's words on a refusal, over the real tool.
  it("serves the View's mcpStudioApi over canvas_studio", async () => {
    const { client, key, file, dir } = await appServer()
    const api = mcpStudioApi({
      callServerTool: (params) =>
        client.callTool(params) as ReturnType<Parameters<typeof mcpStudioApi>[0]['callServerTool']>,
    })
    const state = await api.state(key, 'pricing')
    expect(state.projects[0]?.file.name).toBe('Pricing')
    const home = await api.readArtboard(file, 'home')
    expect(home?.html).toContain('Home')
    const saved = await api.saveArtboard(file, 'home', '<h1>Hi</h1>', home?.version ?? '', [])
    expect(saved.status).toBe('ok')
    expect(
      await api.saveArtboard(file, 'home', '<h1>Late</h1>', home?.version ?? '', []),
    ).toMatchObject({ status: 'conflict', html: '<h1>Hi</h1>' })
    expect(await api.readArtboard(file, 'gone')).toBeUndefined()
    await expect(api.renameFile(key, 'nope', 'X')).rejects.toMatchObject({ code: 'not_found' })
    const exported = await api.saveExport?.(key, 'home.svg', new Blob(['<svg/>']))
    expect(await readFile(join(dir, exported?.path ?? ''), 'utf8')).toBe('<svg/>')
  })

  // Claude Desktop shows MCP Apps without declaring the extension: the app goes to every client.
  it('lists canvas_open, the app-only canvas_studio and the View, declared or not', async () => {
    const declared = await appServer({ apps: true })
    expect(names((await declared.client.listTools()).tools)).toContain('canvas_studio')
    expect((await declared.client.listResources()).resources).toHaveLength(1)
    const { client, reads, key, dir } = await appServer()
    const { tools } = await client.listTools()
    // The project, the version and a hash of the build: a rebuilt View of the same version is a
    // new address, and another project's View is another one.
    const hash = await viewHash(studioViewHtml(VIEW, key))
    expect(hash).toMatch(/^[0-9a-f]{10}$/)
    expect(await viewHash(`${VIEW} `)).not.toBe(hash)
    const uri = `ui://canvas4agents/${key}/studio-9.9.9-${hash}.html`
    expect(tools.find((tool) => tool.name === 'canvas_open')?.description).toContain(
      `This server's project is the folder ${dir};`,
    )
    const byName = (name: string) => tools.find((tool) => tool.name === name)
    expect(byName('canvas_open')?._meta).toEqual({
      ui: { resourceUri: uri },
      'ui/resourceUri': uri,
    })
    expect(byName('canvas_create')?._meta).toEqual({
      ui: { resourceUri: uri },
      'ui/resourceUri': uri,
    })
    expect(byName('canvas_studio')?._meta).toEqual({ ui: { visibility: ['app'] } })
    expect(byName('canvas_studio')?.inputSchema.required).toEqual(['op'])
    expect(byName('canvas_read')?._meta).toBeUndefined()

    const { resources } = await client.listResources()
    expect(resources).toEqual([
      expect.objectContaining({ uri, mimeType: 'text/html;profile=mcp-app' }),
    ])
    const read = await client.readResource({ uri })
    const content = read.contents[0] as unknown as {
      mimeType: string
      text: string
      _meta: { ui: Record<string, unknown> & { csp: { resourceDomains: string[] } } }
    }
    expect(content.mimeType).toBe('text/html;profile=mcp-app')
    expect(content.text).toMatch(/^<!doctype html>/)
    expect(content.text).toContain(`<head><meta name="canvas4agents-project" content="${key}">`)
    expect(content._meta.ui.csp.resourceDomains).toEqual(
      expect.arrayContaining(['https://fonts.googleapis.com', 'https://cdn.example.com']),
    )
    expect(content._meta.ui.csp).not.toHaveProperty('connectDomains')
    expect(content._meta.ui).toMatchObject({
      permissions: { clipboardWrite: {} },
      prefersBorder: false,
      availableDisplayModes: ['inline', 'fullscreen'],
      preferredDisplayMode: 'fullscreen',
    })
    // A host that cached an older address still gets the View; the HTML is read once.
    await client.readResource({ uri: 'ui://canvas4agents/studio-0.0.1.html' })
    expect(reads()).toBe(1)
    await expect(client.readResource({ uri: 'ui://other/x.html' })).rejects.toThrow()
  })

  it('answers the Studio ops through canvas_studio, conflicts as values and refusals as coded errors', async () => {
    const { studio, key, file, dir } = await appServer({ apps: true })
    const state = await studio({ op: 'state', project: key })
    expect(state.isError).toBeUndefined()
    const projects = state.structuredContent?.projects as { key: string; artboards: unknown[] }[]
    expect(projects[0]).toMatchObject({ key, artboards: [expect.objectContaining({ id: 'home' })] })

    const read = (await studio({ op: 'readArtboard', file, id: 'home' })).structuredContent as {
      html: string
      version: string
    }
    expect(read.html).toBe('<h1>Home</h1>')
    const save = (html: string) =>
      studio({ op: 'saveArtboard', file, id: 'home', html, baseVersion: read.version })
    const saved = await save('<h1>One</h1>')
    expect(saved.structuredContent).toMatchObject({ status: 'ok' })
    const stale = await save('<h1>Two</h1>')
    expect(stale.isError).toBeUndefined()
    expect(stale.structuredContent).toEqual({
      status: 'conflict',
      version: (saved.structuredContent as { version: string }).version,
      html: '<h1>One</h1>',
    })
    expect((await studio({ op: 'readArtboard', file, id: 'gone' })).structuredContent).toEqual({
      result: null,
    })
    await studio({ op: 'saveComments', file, comments: [{ id: 'c1' }] })
    expect((await studio({ op: 'comments', file })).structuredContent).toEqual({
      comments: [{ id: 'c1' }],
    })

    const refused = await studio({ op: 'renameArtboard', file, id: 'gone', name: 'X' })
    expect(refused).toMatchObject({
      isError: true,
      structuredContent: { error: { code: 'not_found', message: 'not found' } },
    })
    for (const op of ['nope', 'message', 'run']) {
      expect((await studio({ op })).structuredContent).toEqual({
        error: { code: 'bad_input', message: `unknown op "${op}"` },
      })
    }

    const exported = await studio({
      op: 'saveExport',
      project: key,
      name: 'home.png',
      dataBase64: Buffer.from('png').toString('base64'),
    })
    expect(exported.structuredContent).toMatchObject({ path: '.canvas4agents/exports/home.png' })
    expect(await readFile(join(dir, '.canvas4agents/exports/home.png'), 'utf8')).toBe('png')
    const notBase64 = await studio({
      op: 'saveExport',
      project: key,
      name: 'a.png',
      dataBase64: '%',
    })
    expect(notBase64.structuredContent).toMatchObject({ error: { code: 'bad_input' } })
    // "Save as…" from the View: this backend shows no dialog (an HTTP server, say), so the file
    // goes to the project and the View is told why. A path in the call is never a destination.
    const savedAs = await studio({
      op: 'saveExportAs',
      project: key,
      name: 'home.png',
      path: join(dir, 'elsewhere.png'),
      dataBase64: Buffer.from('png').toString('base64'),
    })
    expect(savedAs.structuredContent).toMatchObject({
      status: 'project',
      reason: 'this server shows no save dialog',
      export: { path: '.canvas4agents/exports/home-2.png' },
    })
    await expect(readFile(join(dir, 'elsewhere.png'))).rejects.toThrow()
    // Opening files needs a server on the person's machine, which this backend was not told of.
    const open = await studio({ op: 'openExport', project: key, path: 'x' })
    expect(open.structuredContent).toMatchObject({ error: { code: 'not_found' } })
  })

  it('opens the Studio on a file with canvas_open', async () => {
    const { client, key, dir } = await appServer({ apps: true })
    const opened = (await client.callTool({ name: 'canvas_open', arguments: {} })) as {
      content: { text: string }[]
      structuredContent: Record<string, unknown>
    }
    // Which project, where, and its files: a model with two servers sees it opened the wrong one.
    expect(opened.content[0]?.text).toBe(
      `Opened the Studio on "Main" (1 artboard) of the project in ${dir}. Its files: Main, Pricing.`,
    )
    expect(opened.structuredContent).toEqual({
      project: key,
      directory: dir,
      files: ['Main', 'Pricing'],
      file: expect.objectContaining({ slug: 'main', name: 'Main' }),
      artboards: [{ id: 'home', name: 'Home', version: expect.any(String) }],
    })
    const pricing = (await client.callTool({
      name: 'canvas_open',
      arguments: { file: 'Pricing' },
    })) as unknown as { structuredContent: { file: { slug: string }; artboards: unknown[] } }
    expect(pricing.structuredContent.file.slug).toBe('pricing')
    expect(pricing.structuredContent.artboards).toEqual([])
    const missing = (await client.callTool({
      name: 'canvas_open',
      arguments: { file: 'Nope' },
    })) as {
      content: { text: string }[]
      isError?: boolean
    }
    expect(missing.isError).toBe(true)
    expect(missing.content[0]?.text).toContain('No file \\"Nope\\". The files: Main, Pricing.')
  })

  // ChatGPT with two canvas4agents connectors (other projects): each server's View has its own
  // address and knows its project, and canvas_create says which project its View shows, so a host
  // never shows one server's View on the other's data (an empty "Main").
  it('keeps two servers on other projects apart', async () => {
    const one = await appServer({ apps: true })
    const two = await appServer({ apps: true })
    const [a] = (await one.client.listResources()).resources
    const [b] = (await two.client.listResources()).resources
    expect(a?.uri).toContain(`/${one.key}/`)
    expect(b?.uri).toContain(`/${two.key}/`)
    expect(a?.uri).not.toBe(b?.uri)
    const html = async (server: typeof one, uri: string) =>
      ((await server.client.readResource({ uri })).contents[0] as { text: string }).text
    expect(await html(one, a?.uri ?? '')).toContain(`content="${one.key}"`)
    expect(await html(two, b?.uri ?? '')).toContain(`content="${two.key}"`)
    const created = (await two.client.callTool({
      name: 'canvas_create',
      arguments: { artboards: [{ name: 'Hero', html: '<h1>Hero</h1>' }] },
    })) as { structuredContent?: Record<string, unknown> }
    expect(created.structuredContent).toEqual({ project: two.key })
    // The other server does not serve that project: the View, locked on it, gets nothing.
    const crossed = await one.studio({ op: 'state', project: two.key, only: true })
    expect(crossed.structuredContent).toMatchObject({ projects: [] })
  })

  it('tells the host whether the client declared MCP Apps, for its log', async () => {
    const seen: { declaresApps: boolean; name?: string }[] = []
    await appServer({ apps: true, onClient: (client) => void seen.push(client) })
    await appServer({ onClient: (client) => void seen.push(client) })
    await waitFor(() => seen.length === 2)
    expect(seen).toEqual([
      { name: 'test', version: '0.0.0', declaresApps: true },
      { name: 'test', version: '0.0.0', declaresApps: false },
    ])
  })

  it('turns the app off without the option', async () => {
    const { client } = await connectedMcp({ store: createDirectoryStore(await tempDir()) })
    const { tools } = await client.listTools()
    expect(names(tools)).not.toContain('canvas_open')
    expect(names(tools)).not.toContain('canvas_studio')
    expect(tools.find((tool) => tool.name === 'canvas_create')?._meta).toBeUndefined()
    expect(client.getServerCapabilities()?.resources).toBeUndefined()
  })

  it('opens no browser Studio from canvas_create when the client shows the app', async () => {
    const create = { artboards: [{ name: 'Page', html: '<h1>Page</h1>' }] }
    let opened = 0
    const openEditor = async () => {
      opened++
    }
    for (const [setup, expected] of [
      [{ apps: true }, 0],
      [{}, 1],
      [{ viewFirst: true }, 0],
      [{ apps: true, onCreate: false }, 1],
    ] as const) {
      opened = 0
      const { client, studio } = await appServer({ ...setup, openEditor })
      if ('viewFirst' in setup) await studio({ op: 'state' })
      const made = (await client.callTool({ name: 'canvas_create', arguments: create })) as {
        isError?: boolean
      }
      expect(made.isError).toBeFalsy()
      expect([setup, opened]).toEqual([setup, expected])
    }
  })
})
