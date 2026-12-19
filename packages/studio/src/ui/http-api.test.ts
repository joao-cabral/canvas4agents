import { describe, expect, test } from 'vitest'
import { httpStudioApi } from './http-api.js'

// The Studio page talks to its server only through these routes: the state must arrive as the
// contract's projects, and a save the server refuses must come back as a conflict or a gone
// artboard (never as an error that drops the person's edit, or as a silent success).

type Call = { url: string; method: string; headers: Record<string, string>; body?: string }

function stub(answer: (call: Call) => Response) {
  const calls: Call[] = []
  const fetch = (async (input: string, init: RequestInit = {}) => {
    const call: Call = {
      url: input,
      method: init.method ?? 'GET',
      headers: (init.headers as Record<string, string>) ?? {},
      ...(typeof init.body === 'string' ? { body: init.body } : {}),
    }
    calls.push(call)
    return answer(call)
  }) as typeof globalThis.fetch
  return { calls, fetch }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const PROJECT = {
  key: 'abc123',
  name: 'site',
  directory: '/work/site',
  file: { key: 'f1', slug: 'main', name: 'Main' },
  files: [{ key: 'f1', slug: 'main', name: 'Main', count: 1 }],
  artboards: [{ id: 'home', name: 'Home', version: 'v1', createdAt: 1 }],
  design: { impeccable: false, craft: false, checks: {} },
}

describe('httpStudioApi', () => {
  test('reads the state with the project and file asked for, canvases as projects', async () => {
    const { calls, fetch } = stub(() =>
      json({ hubPort: 4747, hubError: null, canvases: [PROJECT] }),
    )
    const api = httpStudioApi({ base: 'http://127.0.0.1:9/', fetch })
    const state = await api.state('abc123', 'main')
    expect(calls[0]?.url).toBe('http://127.0.0.1:9/api/state?canvas=abc123&file=main')
    expect(state).toEqual({
      hubPort: 4747,
      hubError: null,
      projects: [
        {
          key: 'abc123',
          name: 'site',
          directory: '/work/site',
          file: PROJECT.file,
          files: PROJECT.files,
          artboards: PROJECT.artboards,
        },
      ],
    })
    await api.state()
    expect(calls[1]?.url).toBe('http://127.0.0.1:9/api/state')
  })

  test('saves with the versions seen; 409 is a conflict and 404 is gone', async () => {
    let status = 200
    const { calls, fetch } = stub(() =>
      status === 409
        ? json({ version: 'v3', html: '<h1>Theirs</h1>' }, 409)
        : status === 404
          ? json({ error: 'not found' }, 404)
          : json({ version: 'v2' }),
    )
    const api = httpStudioApi({ fetch })
    expect(await api.saveArtboard('f1', 'home', '<h1>Mine</h1>', 'v1', ['v0'])).toEqual({
      status: 'ok',
      version: 'v2',
    })
    expect(calls[0]).toMatchObject({
      url: '/api/canvases/f1/artboards/home',
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
    })
    expect(JSON.parse(calls[0]?.body ?? '')).toEqual({
      html: '<h1>Mine</h1>',
      baseVersion: 'v1',
      seen: ['v0'],
    })

    status = 409
    expect(await api.saveArtboard('f1', 'home', '<h1>Mine</h1>', 'v1', [])).toEqual({
      status: 'conflict',
      version: 'v3',
      html: '<h1>Theirs</h1>',
    })
    status = 404
    expect(await api.saveArtboard('f1', 'home', '<h1>Mine</h1>', 'v1', [])).toEqual({
      status: 'gone',
    })
  })

  test('reads an artboard as text with its version, and a missing one as undefined', async () => {
    const { fetch } = stub((call) =>
      call.url.endsWith('/home')
        ? new Response('<h1>Home</h1>', { headers: { 'x-version': 'v1' } })
        : new Response('', { status: 404 }),
    )
    const api = httpStudioApi({ fetch })
    expect(await api.readArtboard('f1', 'home')).toEqual({ html: '<h1>Home</h1>', version: 'v1' })
    expect(await api.readArtboard('f1', 'gone')).toBeUndefined()
  })

  test('sends writes as JSON and shows the server error', async () => {
    const { calls, fetch } = stub((call) =>
      call.url.endsWith('/stop')
        ? json({ stopped: 2 })
        : call.method === 'PATCH'
          ? json({ error: 'Another file is named "Main".' }, 409)
          : json({ kept: { id: 'a', name: 'A', group: 'G' }, removed: [], trash: 't1' }),
    )
    const api = httpStudioApi({ fetch })
    await api.keepProposal('f1', 'a')
    expect(calls[0]).toMatchObject({
      url: '/api/canvases/f1/keep',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"id":"a"}',
    })
    await expect(api.renameFile('abc123', 'ideas', 'Main')).rejects.toThrow(
      'Another file is named "Main".',
    )
    expect(calls[1]?.url).toBe('/api/canvases/abc123/files/ideas')
    expect(await api.stop?.('abc123')).toBe(2)
  })
})
