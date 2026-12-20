// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Workspace } from '@canvas4agents/workspace'
import { ActivityHub } from 'canvas4agents/agent'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createStudioBackend, type StudioBackend, StudioError } from '../server/backend.js'
import { CaptureQueue } from '../server/captures.js'
import { McpStudioError, type McpToolCaller, mcpStudioApi } from './mcp-api.js'

// In a chat client the Studio reaches its backend only through the host's tool calls: every
// method must reach the right op with the right arguments, and a refusal must keep the server's
// words, or the Studio would save into the wrong file or show "failed" with no reason.

let dir: string
let workspace: Workspace
let backend: StudioBackend
let activity: ActivityHub
let project: string
let file: string
const calls: { name: string; arguments?: Record<string, unknown> }[] = []

/** The host and the server's `canvas_studio`, as `@canvas4agents/mcp` answers it. */
const app: McpToolCaller = {
  async callServerTool(params) {
    calls.push(params)
    const { op, dataBase64, ...args } = params.arguments ?? {}
    try {
      if (op === 'saveExport') args.data = new Uint8Array(Buffer.from(String(dataBase64), 'base64'))
      const result = await backend.run(String(op), args)
      return {
        content: [{ type: 'text', text: `${String(op)}: done` }],
        structuredContent:
          result && typeof result === 'object' ? result : { result: result ?? null },
      }
    } catch (error) {
      const code = error instanceof StudioError ? error.code : 'server_error'
      return {
        content: [{ type: 'text', text: (error as Error).message }],
        structuredContent: { error: { code, message: (error as Error).message } },
        isError: true,
      }
    }
  },
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'c4a-mcp-api-'))
  workspace = new Workspace()
  const site = workspace.open(path.join(dir, 'site'))
  const main = await site.createFile('Main')
  await main.create([{ name: 'Home', html: '<h1>Home</h1>' }])
  await main.create(
    [
      { name: 'A', html: '<h1>A</h1>' },
      { name: 'B', html: '<h1>B</h1>' },
    ],
    'Hero',
  )
  project = site.key
  file = main.key
  activity = new ActivityHub()
  backend = createStudioBackend({ workspace, activity })
  calls.length = 0
})

afterEach(async () => {
  vi.useRealTimers()
  await rm(dir, { recursive: true, force: true })
})

describe('mcpStudioApi', () => {
  test('reads the state with the file asked for, and no hub port', async () => {
    const api = mcpStudioApi(app)
    const state = await api.state(project, 'main')
    expect(calls.at(-1)?.arguments).toEqual({ op: 'state', project, slug: 'main' })
    expect(state.hubPort).toBeNull()
    await api.state(project, null, { only: true })
    expect(calls.at(-1)?.arguments).toEqual({ op: 'state', project, only: true })
    expect(state.projects[0]?.artboards.map((artboard) => artboard.name)).toEqual([
      'Home',
      'A',
      'B',
    ])
  })

  test('saves at the version read, and answers a conflict as a value', async () => {
    const api = mcpStudioApi(app)
    const read = await api.readArtboard(file, 'home')
    expect(read?.html).toContain('Home')
    const saved = await api.saveArtboard(file, 'home', '<h1>Mine</h1>', read?.version ?? '', [])
    expect(saved.status).toBe('ok')
    expect(calls.at(-1)?.arguments).toMatchObject({
      op: 'saveArtboard',
      file,
      id: 'home',
      seen: [],
    })
    const stale = await api.saveArtboard(file, 'home', '<h1>Old</h1>', read?.version ?? '', [])
    expect(stale).toMatchObject({ status: 'conflict', html: '<h1>Mine</h1>' })
  })

  test('a gone artboard reads as undefined; a refusal keeps the server text and code', async () => {
    const api = mcpStudioApi(app)
    expect(await api.readArtboard(file, 'nope')).toBeUndefined()
    const error = await api.renameArtboard(file, 'nope', 'X').catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(McpStudioError)
    expect(error).toMatchObject({ code: 'not_found' })
    await expect(api.createFile('missing', {})).rejects.toThrow('canvas')
  })

  test('files, artboards, comments and keep go to their ops', async () => {
    const api = mcpStudioApi(app)
    const made = await api.createFile(project, { name: 'Pricing' })
    expect(made.name).toBe('Pricing')
    await api.renameFile(project, made.slug, 'Plans')
    await api.openFile(project, made.slug)
    const artboard = await api.createArtboard(file, { name: 'Contact', html: '<h1>Hi</h1>' })
    await api.renameArtboard(file, artboard.id, 'Say hi')
    await api.deleteArtboard(file, artboard.id)
    await api.saveComments(file, [{ id: 'c1', artboardId: 'home', body: 'Bigger' }])
    expect(await api.comments(file)).toEqual([{ id: 'c1', artboardId: 'home', body: 'Bigger' }])
    const kept = await api.keepProposal(file, 'hero-a')
    expect(kept.removed.map((entry) => entry.name)).toEqual(['B'])
    expect((await api.restoreProposals(file, kept.trash)).restored).toEqual(['hero-b'])
    await api.deleteFile(project, made.slug)
    expect(calls.map((call) => call.arguments?.op)).toEqual([
      'createFile',
      'renameFile',
      'openFile',
      'createArtboard',
      'renameArtboard',
      'deleteArtboard',
      'saveComments',
      'comments',
      'keepProposal',
      'restoreProposals',
      'deleteFile',
    ])
  })

  test('saves an export as base64 bytes in the project', async () => {
    const api = mcpStudioApi(app)
    const bytes = new Uint8Array(70_000).map((_, index) => index % 251)
    const saved = await api.saveExport?.(project, 'home@2x.png', new Blob([bytes]))
    expect(typeof calls.at(-1)?.arguments?.dataBase64).toBe('string')
    expect(saved?.path).toMatch(/home@2x\.png$/)
    const written = await readFile(path.join(dir, 'site', saved?.path ?? ''))
    expect(new Uint8Array(written)).toEqual(bytes)
    expect((await api.exports?.(project))?.exports.map((item) => item.name)).toEqual([
      'home@2x.png',
    ])
  })

  test('polls the activity and does not lose the events between two reads', async () => {
    vi.useFakeTimers()
    const api = mcpStudioApi(app, { activityInterval: 1000 })
    const seen: number[][] = []
    const stop = api.activity?.(project, (state) =>
      seen.push(state.events.map((event) => event.id)),
    )
    await vi.advanceTimersByTimeAsync(10)
    const at = Date.now()
    activity.publish({ project, action: 'create', label: 'Creating', phase: 'start' }, at)
    activity.publish({ project, action: 'create', label: 'Created', phase: 'end' }, at)
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen.at(-1)).toEqual([1, 2])
    const sinces = calls.map((call) => call.arguments?.since)
    expect(sinces.slice(0, 2)).toEqual([0, 0])
    activity.publish({ project, action: 'edit', label: 'Editing', phase: 'start' }, Date.now())
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen.at(-1)).toEqual([1, 2, 3])
    expect(calls.at(-1)?.arguments?.since).toBe(2)
    stop?.()
    const count = calls.length
    await vi.advanceTimersByTimeAsync(3000)
    expect(calls.length).toBe(count)
  })

  test("draws the agent's captures that come with the activity and answers each", async () => {
    vi.useFakeTimers()
    const captures = new CaptureQueue()
    backend = createStudioBackend({ workspace, activity, captures })
    const api = mcpStudioApi(app, { activityInterval: 1000 })
    const image = { data: 'iVBORw0KGgo=', mimeType: 'image/png', width: 8, height: 6 }
    const drawn: string[] = []
    const stopDrawing = api.onCaptureRequest?.(project, async (request) => {
      drawn.push(`${request.file}:${request.id}`)
      if (request.id === 'gone') throw new Error('No artboard "gone".')
      return image
    })
    const stop = api.activity?.(project, () => {})
    await vi.advanceTimersByTimeAsync(10)
    const ok = captures.request(project, { file: 'main', id: 'home' })
    const fails = captures.request(project, { file: 'main', id: 'gone' })
    const failed = expect(fails).rejects.toThrow('No artboard "gone".')
    await vi.advanceTimersByTimeAsync(1000)
    await expect(ok).resolves.toEqual(image)
    await failed
    expect(drawn).toEqual(['main:home', 'main:gone'])

    // Nobody to draw (the Studio left): the agent hears why instead of waiting.
    stopDrawing?.()
    const orphan = captures.request(project, { file: 'main', id: 'home' })
    const told = expect(orphan).rejects.toThrow('cannot capture yet')
    await vi.advanceTimersByTimeAsync(1000)
    await told
    stop?.()
  })

  test('stops asking for activity on a server without it', async () => {
    vi.useFakeTimers()
    backend = createStudioBackend({ workspace })
    const api = mcpStudioApi(app)
    api.activity?.(project, () => {})
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls.filter((call) => call.arguments?.op === 'activity')).toHaveLength(1)
  })
})
