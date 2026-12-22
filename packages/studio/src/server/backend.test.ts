// @vitest-environment node
/// <reference types="node" />
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Workspace } from '@canvas4agents/workspace'
import { ActivityHub, DesignFindings, DraftTracker } from 'canvas4agents/agent'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STUDIO_DOCUMENT_LIMIT } from '../api.js'
import {
  createStudioBackend,
  STUDIO_OPS,
  type StudioBackend,
  type StudioBackendOptions,
  StudioError,
  type StudioErrorCode,
} from './backend.js'
import { CaptureQueue } from './captures.js'

// The backend is what the Studio's HTTP routes and its app tool both call: each op, without a
// transport, must give the values of `StudioApi` and refuse with a typed error.

let dir: string
let workspace: Workspace
let backend: StudioBackend
let project: string
let file: string
let mainFile: { replyComment(commentId: string, body: string): Promise<boolean> }
const messages: Record<string, unknown>[] = []

const make = (options: Partial<StudioBackendOptions> = {}) =>
  createStudioBackend({ workspace, onMessage: (message) => messages.push(message), ...options })

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'c4a-backend-'))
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
  mainFile = main
  messages.length = 0
  backend = make()
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

/** The op rejects with a `StudioError` of this code (and message, when given). */
async function refused(promise: Promise<unknown>, code: StudioErrorCode, message?: string) {
  const error = await promise.then(
    () => undefined,
    (error: unknown) => error,
  )
  expect(error).toBeInstanceOf(StudioError)
  expect((error as StudioError).code).toBe(code)
  if (message !== undefined) expect((error as StudioError).message).toBe(message)
}

const ids = async () =>
  (await backend.state({ project })).projects[0]?.artboards.map((artboard) => artboard.id)

describe('Studio backend', () => {
  it('gives the state: projects, files, the shown file and its findings', async () => {
    const findings = new DesignFindings()
    backend = make({ hubPort: () => 4747, hubError: () => 'none', designFindings: findings })
    const state = await backend.state({})
    expect(state.hubPort).toBe(4747)
    expect(state.hubError).toBe('none')
    expect(state.projects[0]).toMatchObject({
      key: project,
      file: { key: file, slug: 'main', name: 'Main' },
      files: [expect.objectContaining({ slug: 'main', count: 3 })],
    })
    expect(await ids()).toEqual(['home', 'hero-a', 'hero-b'])
    findings.set(
      project,
      'main',
      ['home'],
      [{ file: 'main', artboard: 'home', rule: 'tiny-text', severity: 'error', message: 'Small' }],
    )
    expect((await backend.state({ project, slug: 'main' })).projects[0]?.findings).toEqual({
      home: [expect.objectContaining({ rule: 'tiny-text' })],
    })
    // An empty project is listed only when it is the one asked for.
    const empty = workspace.open(path.join(dir, 'empty'))
    expect((await backend.state({})).projects.map((entry) => entry.key)).toEqual([project])
    expect((await backend.state({ project: empty.key })).projects).toHaveLength(2)
  })

  it('tells about a new version until it is dismissed', async () => {
    expect(await backend.state({})).not.toHaveProperty('update')
    await refused(backend.dismissUpdate({ version: '2.0.0' }), 'not_found')
    const update = { current: '1.0.0', latest: '2.0.0', how: 'Restart.', url: 'https://x.test' }
    let dismissed = ''
    backend = make({
      update: {
        notice: () => (dismissed === update.latest ? undefined : update),
        dismiss: (version) => {
          dismissed = version
        },
      },
    })
    expect((await backend.state({})).update).toEqual(update)
    await refused(backend.run('dismissUpdate', {}) as Promise<unknown>, 'bad_input')
    await backend.dismissUpdate({ version: '2.0.0' })
    expect(await backend.state({})).not.toHaveProperty('update')
  })

  it('makes, copies, renames, opens and deletes files', async () => {
    const landing = await backend.createFile({ project, name: ' Landing ' })
    expect(landing).toMatchObject({ slug: 'landing', name: 'Landing' })
    await refused(backend.createFile({ project, name: 'landing' }), 'conflict', 'name taken')
    await refused(backend.createFile({ project, from: 'nope' }), 'not_found')
    expect(await backend.createFile({ project, from: 'main' })).toMatchObject({ name: 'Main copy' })
    expect(await backend.createFile({ project })).toMatchObject({ name: 'Untitled' })
    expect(await backend.createFile({ project })).toMatchObject({ name: 'Untitled 2' })

    expect(await backend.renameFile({ project, slug: 'landing', name: 'Pricing' })).toMatchObject({
      name: 'Pricing',
    })
    await refused(backend.renameFile({ project, slug: 'landing', name: ' ' }), 'bad_input')
    await refused(backend.renameFile({ project, slug: 'gone', name: 'X' }), 'not_found')
    await refused(backend.renameFile({ project, slug: '../x', name: 'X' }), 'not_found')

    await backend.openFile({ project, slug: 'landing' })
    expect((await backend.state({})).projects[0]?.file.slug).toBe('landing')
    await refused(backend.openFile({ project, slug: 'gone' }), 'not_found')
    await refused(backend.openFile({ project, slug: 5 as unknown as string }), 'bad_input')

    await backend.deleteFile({ project, slug: 'landing' })
    await refused(backend.deleteFile({ project, slug: 'landing' }), 'not_found')
    await refused(backend.createFile({ project: '000000000000' }), 'not_found', 'canvas')
  })

  it('reads and saves at a version, refuses an unseen change, accepts one the page saw', async () => {
    const first = await backend.readArtboard({ file, id: 'home' })
    expect(first?.html).toBe('<h1>Home</h1>')
    const base = first?.version ?? ''
    const one = await backend.saveArtboard({
      file,
      id: 'home',
      html: '<h1>One</h1>',
      baseVersion: base,
    })
    expect(one.status).toBe('ok')
    const version = one.status === 'ok' ? one.version : ''
    expect(
      await backend.saveArtboard({ file, id: 'home', html: '<h1>Two</h1>', baseVersion: base }),
    ).toEqual({ status: 'conflict', version, html: '<h1>One</h1>' })
    expect(
      await backend.saveArtboard({
        file,
        id: 'home',
        html: '<h1>Two</h1>',
        baseVersion: base,
        seen: [version],
      }),
    ).toMatchObject({ status: 'ok' })
    expect((await backend.readArtboard({ file, id: 'home' }))?.html).toBe('<h1>Two</h1>')
    expect(await backend.saveArtboard({ file, id: 'nope', html: 'x', baseVersion: base })).toEqual({
      status: 'gone',
    })
    expect(await backend.readArtboard({ file, id: 'nope' })).toBeNull()
    await refused(
      backend.saveArtboard({ file, id: 'home', html: 1 as unknown as string, baseVersion: base }),
      'bad_input',
      'html and baseVersion are required',
    )
    await refused(
      backend.saveArtboard({
        file,
        id: 'home',
        html: 'x'.repeat(STUDIO_DOCUMENT_LIMIT + 1),
        baseVersion: base,
      }),
      'too_large',
    )
    await refused(backend.readArtboard({ file, id: '../x' }), 'not_found')
    await refused(backend.readArtboard({ file: '000000000000', id: 'home' }), 'not_found', 'canvas')
    // A project key stands for its default file.
    expect((await backend.readArtboard({ file: project, id: 'home' }))?.html).toBe('<h1>Two</h1>')
  })

  it('makes, copies, renames and deletes artboards', async () => {
    const blank = await backend.createArtboard({ file })
    expect(blank).toMatchObject({ name: 'Untitled' })
    expect((await backend.readArtboard({ file, id: blank.id }))?.html).toContain(
      '<h1>Untitled</h1>',
    )
    const copy = await backend.createArtboard({ file, from: 'hero-a' })
    expect(copy).toMatchObject({ name: 'A copy', group: 'Hero' })
    expect((await ids())?.slice(0, 3)).toEqual(['home', 'hero-a', copy.id])
    await refused(backend.createArtboard({ file, from: 'nope' }), 'not_found')

    const renamed = await backend.renameArtboard({ file, id: 'home', name: 'Start' })
    expect(renamed).toMatchObject({ id: 'home', name: 'Start' })
    expect(renamed.version).toBeTruthy()
    await refused(backend.renameArtboard({ file, id: 'home', name: '' }), 'bad_input')
    await refused(backend.renameArtboard({ file, id: 'nope', name: 'X' }), 'not_found')

    await backend.deleteArtboard({ file, id: blank.id })
    await refused(backend.deleteArtboard({ file, id: blank.id }), 'not_found')
  })

  it('keeps a proposal and restores the others', async () => {
    const kept = await backend.keepProposal({ file, id: 'hero-a' })
    expect(kept.kept).toEqual({ id: 'hero-a', name: 'A', group: 'Hero' })
    expect(kept.removed).toEqual([{ id: 'hero-b', name: 'B' }])
    expect(await ids()).toEqual(['home', 'hero-a'])
    await refused(backend.keepProposal({ file, id: 'hero-a' }), 'conflict', 'no other proposal')
    await refused(backend.keepProposal({ file, id: 'home' }), 'not_found', 'not a proposal')
    expect(await backend.restoreProposals({ file, trash: kept.trash })).toEqual({
      restored: ['hero-b'],
    })
    expect(await ids()).toEqual(['home', 'hero-a', 'hero-b'])
    await refused(backend.restoreProposals({ file, trash: 'nope' }), 'not_found')
  })

  it('saves and reads comments', async () => {
    expect(await backend.comments({ file })).toEqual({ comments: [] })
    const comments = [{ id: 'c1', body: 'Bigger' }]
    await backend.saveComments({ file, comments })
    expect(await backend.comments({ file })).toEqual({ comments })
    await refused(
      backend.saveComments({ file, comments: {} as unknown as unknown[] }),
      'bad_input',
      'comments must be an array',
    )
    await refused(
      backend.saveComments({ file, comments: ['x'.repeat(STUDIO_DOCUMENT_LIMIT)] }),
      'too_large',
    )
  })

  it("versions the comments and keeps the agent's reply a page did not see", async () => {
    const version = async () => (await backend.state({ project })).projects[0]?.commentsVersion
    expect(await version()).toBe('')
    const comment = { id: 'c1', body: 'Bigger', replies: [] }
    await backend.saveComments({ file, comments: [comment] })
    const saved = await version()
    expect(saved).toMatch(/^[0-9a-f]{12}$/)
    // The agent replies on disk (no live editor): the version changes.
    expect(await mainFile.replyComment('c1', 'Done')).toBe(true)
    expect(await version()).not.toBe(saved)
    // The page saves its list from before the reply (an edit of the body): the reply stays.
    await backend.saveComments({ file, comments: [{ ...comment, body: 'Much bigger' }] })
    const [after] = (await backend.comments({ file })).comments as {
      body: string
      replies: { author: string; body: string }[]
    }[]
    expect(after?.body).toBe('Much bigger')
    expect(after?.replies.map((reply) => [reply.author, reply.body])).toEqual([
      ['assistant', 'Done'],
    ])
  })

  it('lists the components with their styles', async () => {
    expect(await backend.components({ project })).toMatchObject({ file: null, components: [] })
    const site = workspace.byKey(project)
    const components = await site?.createFile('Components')
    await components?.create([
      {
        name: 'Buttons',
        html: '<style>.b{color:red}</style><button data-component="Button" data-variant="primary">Go</button>',
      },
    ])
    const listed = await backend.components({ project })
    expect(listed.file?.slug).toBe('components')
    expect(listed.limit).toBeGreaterThan(0)
    expect(listed.components).toEqual([
      expect.objectContaining({
        name: 'Button',
        variants: [expect.objectContaining({ variant: 'primary' })],
      }),
    ])
    expect(Object.values(listed.styles).join('')).toContain('.b{color:red}')
  })

  it('saves exports without replacing one, lists, opens and reveals them', async () => {
    const data = new TextEncoder().encode('one')
    expect(await backend.saveExport({ project, name: 'home@2x.png', data })).toMatchObject({
      path: '.canvas4agents/exports/home@2x.png',
      size: 3,
    })
    expect(await backend.saveExport({ project, name: 'home@2x.png', data })).toMatchObject({
      path: '.canvas4agents/exports/home@2x-2.png',
    })
    await refused(backend.saveExport({ project, name: '../x.png', data }), 'bad_input')
    await refused(backend.saveExport({ project, name: 'run.sh', data }), 'bad_input')
    await refused(
      backend.saveExport({ project, name: 'a.png', data: 'x' as unknown as Uint8Array }),
      'bad_input',
    )
    await refused(backend.exports({ project: '000000000000' }), 'not_found', 'unknown project')

    const listed = await backend.exports({ project })
    expect(listed.open).toBe(false)
    expect(listed.exports.map((item) => item.name).sort()).toEqual(['home@2x-2.png', 'home@2x.png'])

    const where = '.canvas4agents/exports/home@2x.png'
    await refused(
      backend.openExport({ project, path: where }),
      'not_found',
      'opening exports is off',
    )
    const opened: [string, string][] = []
    backend = make({ openExports: (target, how) => void opened.push([path.basename(target), how]) })
    expect((await backend.exports({ project })).open).toBe(true)
    await backend.openExport({ project, path: where })
    await backend.revealExport({ project, path: '.canvas4agents/exports/home@2x-2.png' })
    for (const outside of [
      '.canvas4agents/exports/../../site/x.png',
      '.canvas4agents/exports/missing.png',
      '.canvas4agents/files/main/home.html',
    ]) {
      await refused(backend.openExport({ project, path: outside }), 'not_found')
    }
    expect(opened).toEqual([
      ['home@2x.png', 'open'],
      ['home@2x-2.png', 'reveal'],
    ])
  })

  it('refuses an export folder that links out of the project', async () => {
    const outside = path.join(dir, 'outside')
    await mkdir(outside)
    await writeFile(path.join(outside, 'secret.png'), 'secret')
    await mkdir(path.join(dir, 'site/.canvas4agents'), { recursive: true })
    await symlink(outside, path.join(dir, 'site/.canvas4agents/exports'))
    backend = make({ openExports: () => {} })
    const data = new TextEncoder().encode('x')
    await refused(backend.exports({ project }), 'forbidden')
    await refused(backend.saveExport({ project, name: 'a.png', data }), 'forbidden')
    await refused(
      backend.revealExport({ project, path: '.canvas4agents/exports/secret.png' }),
      'forbidden',
    )
    expect(await readdir(outside)).toEqual(['secret.png'])
  })

  // The inline card reads only the state: what changed last and by whom, the open comments and
  // whether the agent works must be in it (and small: no text of the comments).
  it('gives each artboard its last change, the open comments and the agent', async () => {
    const before = (await backend.state({ project })).projects[0]
    expect(before?.agent).toBeUndefined()
    expect(before?.openComments).toBeUndefined()
    const home = before?.artboards.find((artboard) => artboard.id === 'home')
    // Made through the workspace as an agent does.
    expect(home).toMatchObject({ editedBy: 'agent', updatedAt: expect.any(Number) })
    const baseVersion = home?.version ?? ''
    await backend.saveArtboard({ file, id: 'home', html: '<h1>Mine</h1>', baseVersion })
    const after = (await backend.state({ project })).projects[0]
    expect(after?.artboards.find((artboard) => artboard.id === 'home')?.editedBy).toBe('human')

    const comment = (id: string, resolved = false) => ({
      id,
      artboardId: 'home',
      path: '0',
      body: 'Bigger?',
      createdAt: new Date().toISOString(),
      ...(resolved ? { resolvedAt: new Date().toISOString() } : {}),
    })
    await backend.saveComments({ file, comments: [comment('a'), comment('b'), comment('c', true)] })
    const activity = new ActivityHub()
    backend = make({ activity, drafts: new DraftTracker((draft) => activity.draft(draft)) })
    const idle = (await backend.state({ project })).projects[0]
    expect(idle?.openComments).toBe(2)
    expect(idle?.agent).toEqual({ busy: false })
    activity.touch(project, 'session')
    activity.execution('session', true)
    expect((await backend.state({ project })).projects[0]?.agent).toEqual({ busy: true })
  })

  it('gives the activity and stops the agent', async () => {
    await refused(backend.activity({ project }), 'not_found')
    await refused(backend.stop({ project }), 'not_found')
    const activity = new ActivityHub()
    backend = make({ activity, drafts: new DraftTracker((draft) => activity.draft(draft)) })
    const event = activity.publish({ project, action: 'create', label: 'Home', phase: 'start' })
    const now = await backend.activity({ project })
    expect(now).toMatchObject({ status: { busy: false }, drafts: [], events: [] })
    expect((await backend.activity({ project, since: event.id - 1 })).events).toEqual([event])
    expect(await backend.stop({ project })).toEqual({ stopped: 0 })
    activity.setStopper(project, async () => true)
    activity.touch(project, 'session')
    activity.execution('session', true)
    expect(await backend.stop({ project })).toEqual({ stopped: 1 })
  })

  it("hands the agent's captures out with the activity and takes the View's image", async () => {
    const activity = new ActivityHub()
    const captures = new CaptureQueue()
    backend = make({ activity, captures })
    await refused(
      backend.captured({ project, requestId: 1, error: 'x' }),
      'not_found',
      'no such capture',
    )
    expect((await backend.activity({ project })).captures).toEqual([])
    const pending = captures.request(project, { file: 'main', id: 'home' })
    const [request] = (await backend.activity({ project })).captures ?? []
    expect(request).toMatchObject({ file: 'main', id: 'home' })
    const image = { data: 'iVBORw0KGgo=', mimeType: 'image/png', width: 4, height: 2 }
    await backend.captured({ project, requestId: request?.requestId ?? 0, capture: image })
    await expect(pending).resolves.toEqual(image)

    // Not an image: the agent gets the reason.
    const refusedCapture = captures.request(project, { file: 'main', id: 'home' })
    const [next] = (await backend.activity({ project })).captures ?? []
    await backend.captured({
      project,
      requestId: next?.requestId ?? 0,
      capture: { ...image, mimeType: 'text/html' },
    })
    await expect(refusedCapture).rejects.toThrow('The Studio sent no image.')

    // A cropped image keeps its page's height (the agent is told); other fields are dropped.
    const cropped = captures.request(project, { file: 'main', id: 'home' })
    const [third] = (await backend.activity({ project })).captures ?? []
    await backend.captured({
      project,
      requestId: third?.requestId ?? 0,
      capture: { ...image, pageHeight: 14_000, shownHeight: 10_230, extra: 'x' } as typeof image,
    })
    await expect(cropped).resolves.toEqual({ ...image, pageHeight: 14_000, shownHeight: 10_230 })
  })

  it('passes a message to the host', async () => {
    await backend.message({ message: { type: 'choice', name: 'A' } })
    expect(messages).toEqual([{ type: 'choice', name: 'A' }])
    await refused(
      backend.message({ message: [] as unknown as Record<string, unknown> }),
      'bad_input',
    )
    await refused(
      createStudioBackend({ workspace }).message({ message: { type: 'x' } }),
      'not_found',
      'no host',
    )
  })
})

describe('Studio backend run', () => {
  it('runs every op by name', async () => {
    expect(STUDIO_OPS).toEqual(Object.keys(backend).filter((name) => name !== 'run'))
    expect(await backend.run('comments', { file })).toEqual({ comments: [] })
    const read = await backend.run('readArtboard', { file, id: 'home' })
    expect(read?.html).toBe('<h1>Home</h1>')
  })

  it('refuses an unknown op and arguments that are not an object', async () => {
    await refused(backend.run('nope', {}), 'bad_input', 'unknown op "nope"')
    await refused(backend.run('toString', {}), 'bad_input')
    await refused(backend.run('run', {}), 'bad_input')
    for (const args of [null, [], 'x', 1]) {
      await refused(backend.run('state', args), 'bad_input', 'args must be an object')
    }
  })

  it('refuses through run as the op does', async () => {
    const outside = path.join(dir, 'outside')
    await mkdir(outside)
    await mkdir(path.join(dir, 'site/.canvas4agents'), { recursive: true })
    await symlink(outside, path.join(dir, 'site/.canvas4agents/exports'))
    await refused(
      backend.run('saveExport', { project, name: 'a.png', data: new Uint8Array([1]) }),
      'forbidden',
    )
  })
})
