// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openProject, toolProject } from '@canvas4agents/workspace'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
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
