// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
  it('lists, describes, applies and reports conflicts over a folder', async () => {
    const dir = await tempDir()
    await writeFile(join(dir, 'a.html'), page('Hello'))
    const { client, call, callJson } = await connectedMcp({ store: createDirectoryStore(dir) })

    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort()
    expect(tools).toEqual([
      'apply_operations',
      'describe_document',
      'list_documents',
      'read_document',
    ])

    const { documents } = await callJson('list_documents')
    expect(documents[0].id).toBe('a.html')

    const described = await call('describe_document', { id: 'a.html' })
    const text = described.content[0]?.text ?? ''
    expect(text).toContain(`version: ${contentVersion(page('Hello'))}`)
    expect(text).toContain('[0] h1#title "Hello"')

    const applied = await callJson('apply_operations', {
      id: 'a.html',
      baseVersion: documents[0].version,
      operations: [{ op: 'setText', nodeId: '0', content: 'New title' }],
    })
    expect(applied).toMatchObject({ status: 'ok', changed: true, isError: false })

    const conflict = await callJson('apply_operations', {
      id: 'a.html',
      baseVersion: documents[0].version,
      operations: [{ op: 'remove', selector: '.lead' }],
    })
    expect(conflict).toMatchObject({ status: 'conflict', editedBy: 'agent', isError: true })

    const ambiguous = await callJson('apply_operations', {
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
    const { client, call, callJson } = await connectedMcp({ store: hub, live: hub })
    const tools = (await client.listTools()).tools.map((tool) => tool.name)
    expect(tools).toEqual(expect.arrayContaining(['capture', 'list_comments', 'reply_comment']))

    const capture = await call('capture', { id: 'art-1' })
    expect(capture.content[0]).toMatchObject({ type: 'image', data: 'aGk=', mimeType: 'image/png' })

    const { comments } = await callJson('list_comments')
    expect(comments[0]).toMatchObject({ id: 'c1', nodeId: '0', body: 'Make it shorter' })
    expect(await callJson('reply_comment', { commentId: 'c1', body: 'Done' })).toMatchObject({
      ok: true,
    })
    await waitFor(() => hub.comments()[0]?.replies.length === 1)
  })

  it('tells the agent to open the editor when none is connected', async () => {
    const hub: LiveHub = await startLiveHub({ port: 0 })
    cleanups.push(() => hub.close())
    const { callJson } = await connectedMcp({ store: hub, live: hub })
    const result = await callJson('list_documents')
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
