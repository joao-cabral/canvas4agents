// @vitest-environment node
/// <reference types="node" />
import {
  type ActivityMessage,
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
import { type LiveHub, startLiveHub } from './live-hub.js'

// People open the editor in more than one tab, and apps show one collection (a canvas file) at a
// time. The hub must keep every tab connected (a new tab used to kick the old one out, and the two
// then took turns forever), send the agent's requests to the tab in use, keep tabs alike after a
// write, and tell an editor of another protocol version why it cannot connect instead of retrying.

const page = (title: string) =>
  `<!doctype html><html><body><h1 id="title">${title}</h1></body></html>`

const cleanups: (() => Promise<void> | void)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function waitFor(check: () => boolean | Promise<boolean>, ms = 2000) {
  const start = Date.now()
  while (!(await check())) {
    if (Date.now() - start > ms) throw new Error('timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function hub() {
  const started = await startLiveHub({ port: 0, timeoutMs: 2000 })
  cleanups.push(() => started.close())
  return started
}

const doc = (id: string, title: string, collection?: string): LiveDocument => ({
  id,
  ...(collection ? { collection } : {}),
  name: title,
  html: page(title),
  version: contentVersion(page(title)),
  editedBy: 'human',
})

/** A browser tab with the editor: its documents, the writes and captures it got. */
function tab(
  target: LiveHub,
  documents: LiveDocument[],
  shown?: string,
  project?: string,
  path = '',
) {
  const state = {
    documents: new Map(documents.map((entry) => [`${entry.collection ?? ''}/${entry.id}`, entry])),
    writes: [] as string[],
    captures: [] as string[],
    errors: [] as string[],
    activity: [] as ActivityMessage[],
  }
  const session: LiveSession = connectLiveSession({
    url: `ws://127.0.0.1:${target.port}${path}`,
    reconnectMs: 50,
    WebSocket: WebSocket as unknown as new (url: string) => WebSocketLike,
    onError: (message) => state.errors.push(message),
    onActivity: (message) => state.activity.push(message),
    source: {
      ...(shown ? { shown: () => shown } : {}),
      ...(project ? { project: () => project } : {}),
      documents: () => [...state.documents.values()],
      write: async (id, html, baseVersion, options) => {
        if (options?.project && project && options.project !== project) return { ok: false }
        const key = `${options?.collection ?? ''}/${id}`
        const current = state.documents.get(key)
        if (!current) return { ok: false }
        if (current.version !== baseVersion) return { ok: false, current }
        const version = contentVersion(html)
        state.documents.set(key, { ...current, html, version, editedBy: 'agent' })
        state.writes.push(key)
        return { ok: true, version }
      },
      capture: async (id, options) => {
        state.captures.push(`${options.collection ?? ''}/${id}`)
        return { data: 'aGk=', mimeType: 'image/png', width: 2, height: 1 }
      },
    },
  })
  cleanups.push(() => session.close())
  return { session, state }
}

describe('live hub with several projects', () => {
  // A host serves several projects with one hub, and each project has its "main" file: a tab on
  // one project must never be taken for another's.
  it('tells the projects apart by the project the editors report', async () => {
    const live = await hub()
    const one = tab(live, [doc('home', 'One', 'main')], 'main', 'p1')
    await waitFor(() => live.editors === 1)
    const two = tab(live, [doc('home', 'Two', 'main')], 'main', 'p2')
    await waitFor(() => live.editors === 2)
    two.session.focus()
    await new Promise((resolve) => setTimeout(resolve, 50))

    const p1 = live.forProject('p1')
    const p3 = live.forProject('p3')
    expect(p1.shown).toBe('main')
    expect(p3.shown).toBeUndefined()
    expect(await p3.collection('main')).toBeUndefined()

    const main = await p1.collection('main')
    if (!main) throw new Error('no collection')
    const current = await read(main, 'home')
    if (!current.ok) throw new Error(current.message)
    expect(current.html).toContain('One')
    const result = await apply(
      main,
      'home',
      [{ op: 'setText', selector: '#title', content: 'Agent' }],
      { baseVersion: current.version },
    )
    expect(result).toMatchObject({ status: 'ok' })
    expect(one.state.writes).toEqual(['main/home'])
    expect(two.state.writes).toEqual([])
    expect(two.state.documents.get('main/home')?.html).toBe(page('Two'))

    await live.forProject('p2').capture('main:home')
    expect(two.state.captures).toEqual(['main/home'])
    expect(one.state.captures).toEqual([])
  })

  it('keeps the old matching for editors that report no project', async () => {
    const live = await hub()
    tab(live, [doc('home', 'Plain', 'main')], 'main')
    await waitFor(() => live.editors === 1)
    const scoped = live.forProject('p1')
    expect(scoped.shown).toBe('main')
    expect((await scoped.list()).map((entry) => entry.id)).toEqual(['main:home'])
  })
})

describe('live hub exports', () => {
  // Export is optional in the protocol: only an editor that says it can export gets one, with
  // the options the agent asked for.
  it('sends exports only to an editor that exports, with the options', async () => {
    const live = await hub()
    tab(live, [doc('home', 'Old', 'main')], 'main', 'p1')
    await waitFor(() => live.editors === 1)
    expect(live.forProject('p1').capabilities.export).toBe(false)
    await expect(
      live.forProject('p1').exportArtboard('main:home', { format: 'png' }),
    ).rejects.toThrow('No document "main:home" in an editor that can export')

    const asked: unknown[] = []
    const session = connectLiveSession({
      url: `ws://127.0.0.1:${live.port}`,
      reconnectMs: 50,
      WebSocket: WebSocket as unknown as new (url: string) => WebSocketLike,
      source: {
        shown: () => 'main',
        project: () => 'p2',
        documents: () => [doc('home', 'New', 'main')],
        write: async () => ({ ok: false }),
        export: async (id, options) => {
          asked.push({ id, ...options })
          return {
            data: 'aGk=',
            mimeType: 'image/png',
            width: 2,
            height: 1,
            pageWidth: 1,
            pageHeight: 1,
          }
        },
      },
    })
    cleanups.push(() => session.close())
    await waitFor(() => live.editors === 2)
    const p2 = live.forProject('p2')
    expect(p2.capabilities.export).toBe(true)
    const exported = await p2.exportArtboard('main:home', {
      format: 'png',
      scale: 1,
      nodeId: '0.1',
      transparent: true,
    })
    expect(exported).toMatchObject({ data: 'aGk=', width: 2 })
    expect(asked).toEqual([
      {
        id: 'home',
        format: 'png',
        scale: 1,
        nodeId: '0.1',
        transparent: true,
        collection: 'main',
        project: 'p2',
      },
    ])
  })
})

describe('live hub corners', () => {
  // The design check measures a page before any editor lists it (canvas_create just wrote it): any
  // editor of the project that measures takes it, and what it answers is checked.
  it('asks an editor of the project that measures, and drops malformed answers', async () => {
    const live = await hub()
    tab(live, [doc('home', 'Old', 'main')], 'main', 'p1')
    await waitFor(() => live.editors === 1)
    expect(live.forProject('p1').capabilities.corners).toBe(false)
    await expect(live.forProject('p1').corners({ html: '<p>x</p>' })).rejects.toThrow()

    const asked: unknown[] = []
    const corner = { path: '0.1', outer: 16, distance: 8, inner: 16 }
    const session = connectLiveSession({
      url: `ws://127.0.0.1:${live.port}`,
      reconnectMs: 50,
      WebSocket: WebSocket as unknown as new (url: string) => WebSocketLike,
      source: {
        shown: () => 'main',
        project: () => 'p2',
        documents: () => [],
        write: async () => ({ ok: false }),
        corners: async (request) => {
          asked.push(request)
          return [corner, { ...corner, path: 'body > div' }, { ...corner, inner: Number.NaN }]
        },
      },
    })
    cleanups.push(() => session.close())
    await waitFor(() => live.editors === 2)
    expect(
      await live.forProject('p2').corners({ html: '<p>x</p>', id: 'new', width: 390 }),
    ).toEqual([corner])
    expect(asked).toEqual([{ html: '<p>x</p>', id: 'new', width: 390, project: 'p2' }])
  })
})

describe('live hub with several editors', () => {
  it('keeps every tab, sends requests to the one used last and keeps the others alike', async () => {
    const live = await hub()
    const first = tab(live, [doc('home', 'Hello')])
    await waitFor(() => live.editors === 1)
    const second = tab(live, [doc('home', 'Hello')])
    await waitFor(() => live.editors === 2)
    // Neither tab is pushed out: both stay connected over time.
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(live.editors).toBe(2)
    expect(first.session.status).toBe('connected')

    first.session.focus()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await live.capture('home')
    expect(first.state.captures).toEqual(['/home'])
    expect(second.state.captures).toEqual([])

    const current = await read(live, 'home')
    if (!current.ok) throw new Error(current.message)
    const result = await apply(
      live,
      'home',
      [{ op: 'setText', selector: '#title', content: 'Agent' }],
      { baseVersion: current.version },
    )
    expect(result).toMatchObject({ status: 'ok' })
    await waitFor(() => second.state.writes.length === 1)
    expect(first.state.documents.get('/home')?.html).toBe(page('Agent'))
    expect(second.state.documents.get('/home')?.html).toBe(page('Agent'))

    first.session.close()
    await waitFor(() => live.editors === 1)
    second.session.focus()
    await live.capture('home')
    expect(second.state.captures).toEqual(['/home'])
  })

  it('names documents in a collection by qualified id and scopes a collection', async () => {
    const live = await hub()
    tab(live, [doc('home', 'Landing home', 'landing'), doc('home', 'Main home', 'main')], 'landing')
    await waitFor(async () => (await live.list()).length === 2)

    expect((await live.list()).map((entry) => entry.id).sort()).toEqual([
      'landing:home',
      'main:home',
    ])
    expect(live.shown).toBe('landing')
    expect(await live.collections()).toEqual(
      expect.arrayContaining([
        { slug: 'landing', name: 'landing', count: 1 },
        { slug: 'main', name: 'main', count: 1 },
      ]),
    )

    const landing = await live.collection('Landing')
    if (!landing) throw new Error('no collection')
    expect((await landing.list()).map((entry) => entry.id)).toEqual(['home'])
    const current = await read(landing, 'home')
    if (!current.ok) throw new Error(current.message)
    expect(current.html).toContain('Landing home')
    const result = await apply(
      landing,
      'home',
      [{ op: 'setText', selector: '#title', content: 'New landing' }],
      { baseVersion: current.version },
    )
    expect(result).toMatchObject({ status: 'ok' })
    expect((await live.get('landing:home'))?.html).toContain('New landing')
    expect((await live.get('main:home'))?.html).toContain('Main home')
    expect(await live.collection('nope')).toBeUndefined()
  })

  it('still accepts a version 1 editor', async () => {
    const live = await hub()
    const socket = new WebSocket(`ws://127.0.0.1:${live.port}`)
    cleanups.push(() => socket.close())
    await new Promise((resolve) => socket.once('open', resolve))
    socket.send(
      JSON.stringify({
        type: 'hello',
        protocol: 'canvas4agents-live/1',
        documents: [doc('home', 'Old')],
        capabilities: { capture: false, comments: false },
      }),
    )
    await waitFor(async () => (await live.list()).length === 1)
    expect((await live.get('home'))?.html).toContain('Old')
  })

  it('refuses another protocol with a reason, and the editor stops retrying', async () => {
    const live = await hub()
    const socket = new WebSocket(`ws://127.0.0.1:${live.port}`)
    const messages: string[] = []
    socket.on('message', (data) => messages.push(String(data)))
    const closed = new Promise<number>((resolve) => socket.on('close', (code) => resolve(code)))
    await new Promise((resolve) => socket.once('open', resolve))
    socket.send(
      JSON.stringify({
        type: 'hello',
        protocol: 'canvas4agents-live/9',
        documents: [],
        capabilities: {},
      }),
    )
    expect(await closed).toBe(4001)
    expect(JSON.parse(messages[0] ?? '{}')).toMatchObject({ type: 'error', code: 'protocol' })
    expect(live.editors).toBe(0)

    // The editor side: the session reports the reason and gives up.
    const errors: string[] = []
    let attempts = 0
    const Refused = class {
      readyState = 0
      private listeners = new Map<string, ((event: unknown) => void)[]>()
      constructor() {
        attempts++
        setTimeout(() => {
          this.readyState = 1
          this.emit('open', {})
        }, 0)
      }
      send() {
        this.emit('message', {
          data: JSON.stringify({ type: 'error', code: 'protocol', message: 'Update both.' }),
        })
        this.readyState = 3
        this.emit('close', { code: 4001 })
      }
      close() {}
      addEventListener(type: string, listener: (event: unknown) => void) {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
      }
      private emit(type: string, event: unknown) {
        for (const listener of this.listeners.get(type) ?? []) listener(event)
      }
    }
    const session = connectLiveSession({
      url: 'ws://unused',
      reconnectMs: 10,
      WebSocket: Refused as unknown as new (url: string) => WebSocketLike,
      onError: (message) => errors.push(message),
      source: { documents: () => [], write: async () => ({ ok: false }) },
    })
    cleanups.push(() => session.close())
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(errors).toEqual(['Update both.'])
    expect(attempts).toBe(1)
    expect(session.status).toBe('closed')
  })
})

describe('activity over the live session', () => {
  // The editor shows the agent's cursor, status and drafts from these messages; an editor that
  // opens in the middle of a turn must still see that the agent is working.
  it('forwards what the agent does to every editor, and the running state to a late one', async () => {
    const live = await hub()
    const seen: ActivityMessage[] = []
    const first = connectLiveSession({
      url: `ws://127.0.0.1:${live.port}`,
      reconnectMs: 0,
      WebSocket: WebSocket as unknown as new (url: string) => WebSocketLike,
      onActivity: (message) => seen.push(message),
      source: { documents: () => [doc('home', 'Hello')], write: async () => ({ ok: false }) },
    })
    cleanups.push(() => first.close())
    await waitFor(() => live.editors === 1)

    live.activity.publish({ project: 'p', action: 'read', label: 'Reading Home', phase: 'start' })
    live.activity.touch('p', 's1')
    live.activity.execution('s1', true)
    await waitFor(() => seen.length === 2)
    expect(seen.map((message) => message.type)).toEqual(['agent', 'status'])

    const late: ActivityMessage[] = []
    const second = connectLiveSession({
      url: `ws://127.0.0.1:${live.port}`,
      reconnectMs: 0,
      WebSocket: WebSocket as unknown as new (url: string) => WebSocketLike,
      onActivity: (message) => late.push(message),
      source: { documents: () => [], write: async () => ({ ok: false }) },
    })
    cleanups.push(() => second.close())
    await waitFor(() => late.length === 1)
    expect(late[0]).toEqual({ type: 'status', status: { busy: true, canStop: false } })
  })
})

/** Opens a raw socket; resolves with the upgrade's HTTP status when it is refused. */
function upgrade(url: string, origin?: string) {
  const socket = new WebSocket(url, origin ? { origin } : {})
  cleanups.push(() => socket.terminate())
  const received: string[] = []
  socket.on('message', (data) => received.push(String(data)))
  const closed = new Promise<number>((resolve) => socket.once('close', (code) => resolve(code)))
  const live = { socket, received, closed }
  return new Promise<({ open: true } & typeof live) | { open: false; status: number }>(
    (resolve) => {
      socket.once('open', () => resolve({ open: true, ...live }))
      socket.once('unexpected-response', (_request, response) =>
        resolve({ open: false, status: response.statusCode ?? 0 }),
      )
      socket.once('error', () => undefined)
    },
  )
}

/** Sends messages on a raw socket and waits for the close code and the messages received. */
async function refusal(
  { socket, received, closed }: { socket: WebSocket; received: string[]; closed: Promise<number> },
  messages: object[],
) {
  for (const message of messages) socket.send(JSON.stringify(message))
  return { code: await closed, received: received.map((entry) => JSON.parse(entry)) }
}

const hello = (project: string | undefined, documents: LiveDocument[] = []) => ({
  type: 'hello',
  protocol: 'canvas4agents-live/2',
  documents,
  capabilities: { capture: false, comments: false },
  ...(project ? { project } : {}),
})

describe('live hub origins', () => {
  // A site on the internet must not reach the agent: its page could otherwise read the artboards
  // and get the agent's writes.
  it('refuses the upgrade from another origin by default, and takes local pages', async () => {
    const live = await hub()
    const url = `ws://127.0.0.1:${live.port}`
    expect(await upgrade(url, 'https://evil.example')).toEqual({ open: false, status: 403 })
    expect(await upgrade(url, 'http://localhost:5173')).toMatchObject({ open: true })
    expect(live.editors).toBe(0)
  })

  it('takes only the allowed origins when given', async () => {
    const live = await startLiveHub({
      port: 0,
      allowedOrigins: ['https://canvas4agents.dev'],
    })
    cleanups.push(() => live.close())
    const url = `ws://127.0.0.1:${live.port}`
    expect(await upgrade(url, 'http://localhost:5173')).toEqual({ open: false, status: 403 })
    expect(await upgrade(url, 'https://canvas4agents.dev')).toMatchObject({ open: true })
  })
})

describe('live hub with allowedProjects', () => {
  // A host gives each panel a token in the hub's URL and binds it to the panel's project: the
  // page may not reach another project's artboards, comments or agent activity, and cannot tell
  // an unknown project from another one's.
  const tokens: Record<string, string[]> = { t1: ['p1'], t2: ['p2'] }
  async function boundHub() {
    const seen: string[] = []
    const started = await startLiveHub({
      port: 0,
      timeoutMs: 2000,
      allowedProjects: (request, url) => {
        seen.push(request.url ?? '')
        return tokens[url.pathname.split('/')[1] ?? ''] ?? url.searchParams.getAll('project')
      },
    })
    cleanups.push(() => started.close())
    return { live: started, seen }
  }

  it('lets a panel work on its own project, reading the token from the URL', async () => {
    const { live, seen } = await boundHub()
    const one = tab(live, [doc('home', 'One', 'main')], 'main', 'p1', '/t1/live')
    await waitFor(() => live.editors === 1)
    expect(seen).toEqual(['/t1/live'])
    const main = await live.forProject('p1').collection('main')
    if (!main) throw new Error('no collection')
    const current = await read(main, 'home')
    if (!current.ok) throw new Error(current.message)
    const result = await apply(
      main,
      'home',
      [{ op: 'setText', selector: '#title', content: 'Agent' }],
      { baseVersion: current.version },
    )
    expect(result).toMatchObject({ status: 'ok' })
    expect(one.state.writes).toEqual(['main/home'])
    expect(one.session.status).toBe('connected')

    // `?project=` works as well as a path: the host decides how its URL names the binding.
    tab(live, [doc('home', 'Two', 'main')], 'main', 'p2', '/live?project=p2')
    await waitFor(() => live.editors === 2)
  })

  it('refuses another project, an unknown one and none the same way, and the editor stops', async () => {
    const { live } = await boundHub()
    const other = tab(live, [doc('home', 'Two', 'main')], 'main', 'p2', '/t1/live')
    const unknown = tab(live, [doc('home', 'X', 'main')], 'main', 'nope', '/t1/live')
    const none = tab(live, [doc('home', 'Plain', 'main')], 'main', undefined, '/t1/live')
    await waitFor(
      () =>
        other.session.status === 'closed' &&
        unknown.session.status === 'closed' &&
        none.session.status === 'closed',
    )
    expect(other.state.errors).toEqual(['This connection may not reach that project.'])
    expect(unknown.state.errors).toEqual(other.state.errors)
    expect(none.state.errors).toEqual(other.state.errors)
    expect(live.editors).toBe(0)
    expect(await live.forProject('p2').list()).toEqual([])
    expect(await live.list()).toEqual([])
  })

  it('refuses a token that binds no project at once', async () => {
    const { live } = await boundHub()
    const opened = await upgrade(`ws://127.0.0.1:${live.port}/unknown-token/live`)
    if (!opened.open) throw new Error('refused at the upgrade')
    const { code, received } = await refusal(opened, [])
    expect(code).toBe(4003)
    expect(received).toEqual([
      { type: 'error', code: 'project', message: 'This connection may not reach that project.' },
    ])
  })

  it('refuses a connection that switches to another project, or slips one in', async () => {
    const { live } = await boundHub()
    const url = `ws://127.0.0.1:${live.port}/t1/live`

    const switching = await upgrade(url)
    if (!switching.open) throw new Error('refused')
    const switched = await refusal(switching, [
      hello('p1', [doc('home', 'One')]),
      { type: 'documents', documents: [doc('home', 'Two')], project: 'p2' },
    ])
    expect(switched.code).toBe(4003)

    const slipping = await upgrade(url)
    if (!slipping.open) throw new Error('refused')
    const slipped = await refusal(slipping, [
      hello('p1', [{ ...doc('home', 'Two', 'main'), project: 'p2' }]),
    ])
    expect(slipped.code).toBe(4003)

    const commenting = await upgrade(url)
    if (!commenting.open) throw new Error('refused')
    const commented = await refusal(commenting, [
      hello('p1'),
      {
        type: 'comments',
        comments: [
          {
            id: 'c1',
            documentId: 'home',
            project: 'p2',
            nodeId: '0',
            target: { tag: 'h1', text: '' },
            body: 'Hi',
            authorName: null,
            createdAt: '',
            resolved: false,
            replies: [],
          },
        ],
      },
    ])
    expect(commented.code).toBe(4003)
    await waitFor(() => live.editors === 0)
  })

  it("sends each connection only its projects' activity", async () => {
    const { live } = await boundHub()
    const one = tab(live, [doc('home', 'One', 'main')], 'main', 'p1', '/t1/live')
    const two = tab(live, [doc('home', 'Two', 'main')], 'main', 'p2', '/t2/live')
    await waitFor(() => live.editors === 2)

    live.activity.publish({ project: 'p2', action: 'read', label: 'Reading Two', phase: 'start' })
    live.activity.touch('p2', 's2')
    live.activity.execution('s2', true)
    live.activity.draft({
      call: 'c2',
      project: 'p2',
      state: 'writing',
      artboards: [],
      at: 0,
    })
    live.activity.publish({ project: 'p1', action: 'read', label: 'Reading One', phase: 'start' })
    await waitFor(() => one.state.activity.length === 1 && two.state.activity.length === 3)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(one.state.activity).toEqual([
      { type: 'agent', event: expect.objectContaining({ project: 'p1', label: 'Reading One' }) },
    ])
    expect(two.state.activity.map((message) => message.type)).toEqual(['agent', 'status', 'draft'])

    // A panel that opens while another project's turn runs does not see it running.
    const late = tab(live, [doc('home', 'Late', 'main')], 'main', 'p1', '/t1/live')
    const lateTwo = tab(live, [doc('home', 'Late two', 'main')], 'main', 'p2', '/t2/live')
    await waitFor(() => live.editors === 4 && lateTwo.state.activity.length === 2)
    expect(lateTwo.state.activity.map((message) => message.type)).toEqual(['status', 'draft'])
    expect(late.state.activity).toEqual([])
  })
})

describe('live hub without allowedProjects', () => {
  it('keeps every path and project open, as before', async () => {
    const live = await hub()
    tab(live, [doc('home', 'One', 'main')], 'main', 'p1', '/any/path')
    tab(live, [doc('home', 'Plain')])
    await waitFor(() => live.editors === 2)
    expect((await live.list()).length).toBe(2)
  })
})

describe('port in use', () => {
  it('rejects with code EADDRINUSE, so the CLI can fall back to a free port', async () => {
    const first = await hub()
    await expect(startLiveHub({ port: first.port, timeoutMs: 2000 })).rejects.toMatchObject({
      code: 'EADDRINUSE',
      message: expect.stringContaining('is in use'),
    })
  })
})
