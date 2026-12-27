// @vitest-environment node
/// <reference types="node" />
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Workspace } from '@canvas4agents/workspace'
import { ActivityHub, DesignFindings } from 'canvas4agents/agent'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StudioState } from '../api.js'
import { openerCommand, type StudioServer, startStudioServer, studioUrl } from './index.js'

// The Studio server is how a person's edits reach the project's files: it must never overwrite a
// change it has not seen, must refuse other sites (it has no login), and must answer the routes
// the app's HTTP client uses.

let dir: string
let app: string
let studio: StudioServer
let workspace: Workspace
const messages: Record<string, unknown>[] = []
const findings = new DesignFindings()

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'c4a-studio-'))
  app = path.join(dir, 'app')
  await mkdir(app)
  await writeFile(path.join(app, 'index.html'), '<!doctype html><title>Studio</title>')
  workspace = new Workspace()
  const project = workspace.open(path.join(dir, 'site'))
  const main = await project.createFile('Main')
  await main.create([{ name: 'Home', html: '<h1>Home</h1>' }])
  await main.create(
    [
      { name: 'A', html: '<h1>A</h1>' },
      { name: 'B', html: '<h1>B</h1>' },
    ],
    'Hero',
  )
  messages.length = 0
  studio = await startStudioServer({
    workspace,
    appRoot: app,
    activity: new ActivityHub(),
    hubPort: () => 4747,
    designFindings: findings,
    onMessage: (message) => messages.push(message),
  })
})

afterEach(async () => {
  await studio.close()
  await rm(dir, { recursive: true, force: true })
})

// As the Studio page sends them: its own origin, and JSON.
const call = (route: string, init: RequestInit = {}) =>
  fetch(new URL(route, studio.url), {
    ...init,
    headers: {
      'content-type': 'application/json',
      origin: new URL(studio.url).origin,
      ...init.headers,
    },
  })

async function shown() {
  const state = (await (await call('/api/state')).json()) as {
    hubPort: number
    projects: {
      key: string
      file: { key: string; slug: string }
      files: { slug: string; count: number }[]
      artboards: { id: string; group?: string; version: string }[]
    }[]
  }
  const project = state.projects[0]
  if (!project) throw new Error('no project')
  return { state, project, file: project.file.key }
}

describe('Studio server', () => {
  it('lists the projects with their files and the shown file artboards', async () => {
    const { state, project } = await shown()
    expect(state.hubPort).toBe(4747)
    expect(project.files).toEqual([expect.objectContaining({ slug: 'main', count: 3 })])
    expect(project.artboards.map((artboard) => artboard.id)).toEqual(['home', 'hero-a', 'hero-b'])
    expect(studioUrl(studio.url, project.key, 'main')).toBe(
      `${studio.url}?canvas=${project.key}&file=main`,
    )
  })

  it('answers the projects with the latest design findings of the shown file', async () => {
    const { project } = await shown()
    expect('findings' in project).toBe(false)
    findings.set(
      project.key,
      'main',
      ['home'],
      [{ file: 'main', artboard: 'home', rule: 'tiny-text', severity: 'error', message: 'Small' }],
    )
    const state = (await (await call(`/api/state?project=${project.key}&file=main`)).json()) as {
      projects: { key: string; findings?: Record<string, unknown[]> }[]
    }
    expect(state.projects[0]?.findings).toEqual({
      home: [expect.objectContaining({ rule: 'tiny-text', message: 'Small' })],
    })
    findings.set(project.key, 'main', ['home'], [])
  })

  it('saves at a version, refuses an unseen change, and accepts one the page saw', async () => {
    const { file, project } = await shown()
    const base = project.artboards[0]?.version ?? ''
    const route = `/api/canvases/${file}/artboards/home`
    const read = await call(route)
    expect(read.headers.get('content-type')).toContain('text/plain')
    expect(read.headers.get('x-version')).toBe(base)

    const first = await call(route, {
      method: 'PUT',
      body: JSON.stringify({ html: '<h1>One</h1>', baseVersion: base }),
    })
    const { version } = (await first.json()) as { version: string }
    const stale = await call(route, {
      method: 'PUT',
      body: JSON.stringify({ html: '<h1>Two</h1>', baseVersion: base }),
    })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ version, html: '<h1>One</h1>' })
    const seen = await call(route, {
      method: 'PUT',
      body: JSON.stringify({ html: '<h1>Two</h1>', baseVersion: base, seen: [version] }),
    })
    expect(seen.status).toBe(200)
    expect(await (await call(route)).text()).toBe('<h1>Two</h1>')
    expect((await call(`/api/canvases/${file}/artboards/gone`, { method: 'DELETE' })).status).toBe(
      404,
    )
  })

  it('keeps a proposal and restores the others', async () => {
    const { file } = await shown()
    const kept = await call(`/api/canvases/${file}/keep`, {
      method: 'POST',
      body: JSON.stringify({ id: 'hero-a' }),
    })
    const result = (await kept.json()) as { removed: { id: string }[]; trash: string }
    expect(result.removed.map((artboard) => artboard.id)).toEqual(['hero-b'])
    expect((await shown()).project.artboards.map((artboard) => artboard.id)).toEqual([
      'home',
      'hero-a',
    ])
    const restored = await call(`/api/canvases/${file}/restore`, {
      method: 'POST',
      body: JSON.stringify({ trash: result.trash }),
    })
    expect(await restored.json()).toEqual({ restored: ['hero-b'] })
    expect((await shown()).project.artboards.map((artboard) => artboard.id)).toEqual([
      'home',
      'hero-a',
      'hero-b',
    ])
  })

  it('makes, copies, renames and deletes files and artboards', async () => {
    const { project, file } = await shown()
    const made = await call(`/api/canvases/${project.key}/files`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Landing' }),
    })
    expect(made.status).toBe(201)
    const taken = await call(`/api/canvases/${project.key}/files`, {
      method: 'POST',
      body: JSON.stringify({ name: 'landing' }),
    })
    expect(taken.status).toBe(409)
    const renamed = await call(`/api/canvases/${project.key}/files/landing`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Pricing' }),
    })
    expect(((await renamed.json()) as { name: string }).name).toBe('Pricing')

    const copy = await call(`/api/canvases/${file}/artboards`, {
      method: 'POST',
      body: JSON.stringify({ from: 'hero-a' }),
    })
    const created = (await copy.json()) as {
      id: string
      name: string
      group?: string
      version: string
    }
    expect(created).toMatchObject({ name: 'A copy', group: 'Hero' })
    expect(created.version).toBeTruthy()
    const patch = async (body: unknown) =>
      (
        await call(`/api/canvases/${file}/artboards/${encodeURIComponent(created.id)}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        })
      ).json()
    expect(await patch({ caption: 'Shorter.' })).toMatchObject({
      name: 'A copy',
      caption: 'Shorter.',
    })
    expect(await patch({ caption: '' })).not.toHaveProperty('caption')
    // It has no other version to agree with.
    expect(await patch({ synced: true })).toMatchObject({ error: 'no other version' })
    expect((await shown()).project.artboards.map((artboard) => artboard.id).slice(0, 3)).toEqual([
      'home',
      'hero-a',
      created.id,
    ])
    const comments = [{ id: 'c1', body: 'Bigger' }]
    await call(`/api/canvases/${file}/comments`, {
      method: 'PUT',
      body: JSON.stringify({ comments }),
    })
    expect(await (await call(`/api/canvases/${file}/comments`)).json()).toEqual({ comments })
  })

  it('says where the canvas is and moves it, the keys staying the same', async () => {
    const { file, project } = await shown()
    await mkdir(path.join(dir, 'site'), { recursive: true })
    const route = `/api/canvases/${project.key}/place`
    const move = (to: unknown) => call(route, { method: 'POST', body: JSON.stringify({ to }) })
    const place = async () => {
      const state = (await (await call('/api/state')).json()) as StudioState
      expect(state.projects[0]?.file.key).toBe(file)
      return state.projects[0]?.place
    }
    const inProject = path.join(dir, 'site/.canvas4agents')
    const before = await place()
    expect(before).toMatchObject({ kind: 'computer', other: inProject })
    expect((await move('elsewhere')).status).toBe(400)
    const moved = await move('project')
    expect(moved.status).toBe(200)
    expect(await moved.json()).toEqual({
      kind: 'project',
      folder: inProject,
      other: before?.folder,
    })
    expect(await place()).toMatchObject({ kind: 'project' })
    expect((await call(`/api/canvases/${file}/artboards/home`)).status).toBe(200)

    await mkdir(path.join(before?.folder ?? '', 'files/main'), { recursive: true })
    const refused = await move('computer')
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { error: string }).error).toMatch(/another canvas/)

    studio.setOptions({ workspace, appRoot: app, moveCanvas: false })
    expect(await place()).toEqual({ kind: 'project', folder: inProject })
    expect((await move('computer')).status).toBe(404)
  })

  it('refuses other sites and other host names, and serves the app', async () => {
    const { file } = await shown()
    const foreign = await call(`/api/canvases/${file}/artboards/home`, {
      method: 'DELETE',
      headers: { origin: 'https://example.com' },
    })
    expect(foreign.status).toBe(403)
    const rebound = await new Promise<number>((resolve) => {
      import('node:http').then(({ request }) => {
        const req = request(
          {
            host: '127.0.0.1',
            port: studio.port,
            path: '/api/state',
            headers: { host: `evil.test:${studio.port}` },
          },
          (res) => resolve(res.statusCode ?? 0),
        )
        req.end()
      })
    })
    expect(rebound).toBe(421)
    const page = await call('/')
    expect(await page.text()).toContain('<title>Studio</title>')
    expect((await call('/../package.json')).status).toBe(404)
    await call('/api/message', {
      method: 'POST',
      body: JSON.stringify({ type: 'choice', name: 'A' }),
    })
    expect(messages).toEqual([{ type: 'choice', name: 'A' }])
  })

  it('saves exports in the project without replacing one, lists them, opens and reveals them', async () => {
    const { project } = await shown()
    const route = `/api/exports/${project.key}`
    const save = (name: string, body: string, origin = new URL(studio.url).origin) =>
      fetch(new URL(`${route}?name=${encodeURIComponent(name)}`, studio.url), {
        method: 'POST',
        body,
        headers: { origin, 'content-type': 'image/png' },
      })
    const first = await save('home@2x.png', 'one')
    expect(first.status).toBe(201)
    expect(await first.json()).toMatchObject({
      name: 'home@2x.png',
      path: '.canvas4agents/exports/home@2x.png',
      format: 'png',
      size: 3,
    })
    expect(await (await save('home@2x.png', 'two')).json()).toMatchObject({
      path: '.canvas4agents/exports/home@2x-2.png',
    })
    expect((await save('../x.png', 'x')).status).toBe(400)
    expect((await save('run.sh', 'x')).status).toBe(400)
    expect((await save('a.png', 'x', 'https://example.com')).status).toBe(403)
    expect((await call(`/api/exports/000000000000`)).status).toBe(404)

    const listed = (await (await call(route)).json()) as {
      exports: { name: string; path: string }[]
      open: boolean
    }
    expect(listed.open).toBe(false)
    expect(listed.exports.map((item) => item.name).sort()).toEqual(['home@2x-2.png', 'home@2x.png'])

    // Opening is off unless the server is told it runs on the person's machine.
    const open = (how: 'open' | 'reveal', where: unknown) =>
      call(`${route}/${how}`, { method: 'POST', body: JSON.stringify({ path: where }) })
    expect((await open('open', '.canvas4agents/exports/home@2x.png')).status).toBe(404)
    const opened: [string, string][] = []
    studio.setOptions({
      workspace,
      appRoot: app,
      openExports: (file, how) => {
        opened.push([path.basename(file), how])
      },
    })
    expect(((await (await call(route)).json()) as { open: boolean }).open).toBe(true)
    expect((await open('open', '.canvas4agents/exports/home@2x.png')).status).toBe(204)
    expect((await open('reveal', '.canvas4agents/exports/home@2x-2.png')).status).toBe(204)
    for (const outside of [
      '.canvas4agents/exports/../../site/x.png',
      '.canvas4agents/exports/missing.png',
      `${dir}/app/index.html`,
      '.canvas4agents/files/main/home.html',
    ]) {
      expect((await open('open', outside)).status).toBe(404)
    }
    expect(opened).toEqual([
      ['home@2x.png', 'open'],
      ['home@2x-2.png', 'reveal'],
    ])

    // `true`: the system's opener, found on PATH (a fake one here, so no window opens).
    const bin = path.join(dir, 'bin')
    const log = path.join(dir, 'opened.log')
    await mkdir(bin)
    for (const name of ['open', 'xdg-open']) {
      await writeFile(path.join(bin, name), `#!/bin/sh\necho "$@" >> "${log}"\n`, { mode: 0o755 })
    }
    const before = process.env.PATH
    process.env.PATH = `${bin}${path.delimiter}${before}`
    try {
      studio.setOptions({ workspace, appRoot: app, openExports: true })
      expect((await open('reveal', '.canvas4agents/exports/home@2x.png')).status).toBe(204)
      let written = ''
      for (let tries = 0; tries < 250 && !written; tries++) {
        await new Promise((resolve) => setTimeout(resolve, 20))
        written = await readFile(log, 'utf8').catch(() => '')
      }
      expect(written).toContain(
        process.platform === 'darwin' ? '-R ' : `${path.sep}.canvas4agents${path.sep}exports`,
      )
      expect(written).toContain('exports')
    } finally {
      process.env.PATH = before
    }
  })
})

// A route's failure used to escape the handler as a rejected promise: the request hung and Node
// stopped the process (an unhandled rejection). Each must be answered, and the server go on.
describe('Studio server failures', () => {
  const rejections: unknown[] = []
  const onRejection = (error: unknown) => rejections.push(error)
  beforeEach(() => {
    rejections.length = 0
    process.on('unhandledRejection', onRejection)
  })
  afterEach(() => {
    process.off('unhandledRejection', onRejection)
    expect(rejections).toEqual([])
  })

  const stillServing = async () => expect((await call('/api/state')).status).toBe(200)

  it('answers a body that is not the JSON expected with 400, 413 or 415', async () => {
    const { project, file } = await shown()
    studio.setOptions({ workspace, appRoot: app, openExports: () => {} })
    const routes: [string, string][] = [
      ['PUT', `/api/canvases/${file}/comments`],
      ['POST', `/api/canvases/${file}/keep`],
      ['POST', `/api/canvases/${file}/restore`],
      ['POST', `/api/canvases/${file}/artboards`],
      ['PUT', `/api/canvases/${file}/artboards/home`],
      ['PATCH', `/api/canvases/${file}/artboards/home`],
      ['POST', `/api/canvases/${project.key}/files`],
      ['PATCH', `/api/canvases/${project.key}/files/main`],
      ['PUT', `/api/canvases/${project.key}/open`],
      ['POST', `/api/exports/${project.key}/open`],
      ['POST', `/api/exports/${project.key}/reveal`],
    ]
    for (const [method, route] of routes) {
      for (const body of ['{oops', '[1]', 'null', '']) {
        const answer = await call(route, { method, body })
        expect([route, body, answer.status]).toEqual([route, body, 400])
        expect(((await answer.json()) as { error: string }).error).toMatch(/JSON/)
      }
      const plain = await call(route, {
        method,
        body: '{}',
        headers: { 'content-type': 'text/plain' },
      })
      expect([route, plain.status]).toEqual([route, 415])
    }
    const large = await call('/api/message', {
      method: 'POST',
      body: JSON.stringify({ text: 'x'.repeat(2_000_000) }),
    })
    expect(large.status).toBe(413)
    expect((await call(`/api/canvases/${file}/artboards/%E0%A4%A`)).status).toBe(400)
    await stillServing()
  })

  it('answers a failing route with a short 500 and tells the host', async () => {
    const errors: string[] = []
    const failing = {
      workspace,
      appRoot: app,
      routes: async (_request: unknown, _response: unknown, url: URL) => {
        if (url.pathname !== '/api/boom') return false
        throw new Error('broken\n    at somewhere (file.js:1:1)')
      },
      onError: (error: unknown) => errors.push(String(error)),
    }
    studio.setOptions(failing)
    const answer = await call('/api/boom')
    expect(answer.status).toBe(500)
    expect(await answer.json()).toEqual({ error: 'broken' })
    expect(errors).toHaveLength(1)
    await stillServing()
  })

  it('answers 500 when the machine has no program to open files', async () => {
    const { project } = await shown()
    await call(`/api/exports/${project.key}?name=a.png`, {
      method: 'POST',
      body: 'x',
      headers: { 'content-type': 'image/png' },
    })
    const empty = path.join(dir, 'empty-bin')
    await mkdir(empty)
    const before = process.env.PATH
    process.env.PATH = empty
    try {
      studio.setOptions({ workspace, appRoot: app, openExports: true })
      for (const how of ['open', 'reveal']) {
        const answer = await call(`/api/exports/${project.key}/${how}`, {
          method: 'POST',
          body: JSON.stringify({ path: '.canvas4agents/exports/a.png' }),
        })
        expect(answer.status).toBe(500)
        const { error } = (await answer.json()) as { error: string }
        expect(error).toMatch(/^No (open|xdg-open|explorer\.exe) on this machine/)
        expect(error).not.toContain(' at ')
      }
    } finally {
      process.env.PATH = before
    }
    await stillServing()
  })

  it('refuses an export folder that links out of the project: save, list, open, reveal', async () => {
    const { project } = await shown()
    const outside = path.join(dir, 'outside')
    await mkdir(outside)
    await writeFile(path.join(outside, 'secret.png'), 'secret')
    await mkdir(path.join(dir, 'site/.canvas4agents'), { recursive: true })
    await symlink(outside, path.join(dir, 'site/.canvas4agents/exports'))
    studio.setOptions({ workspace, appRoot: app, openExports: () => {} })
    const route = `/api/exports/${project.key}`
    const answers = [
      await call(route),
      await call(`${route}?name=a.png`, {
        method: 'POST',
        body: 'x',
        headers: { 'content-type': 'image/png' },
      }),
      ...(await Promise.all(
        ['open', 'reveal'].map((how) =>
          call(`${route}/${how}`, {
            method: 'POST',
            body: JSON.stringify({ path: '.canvas4agents/exports/secret.png' }),
          }),
        ),
      )),
    ]
    expect(answers.map((answer) => answer.status)).toEqual([403, 403, 403, 403])
    expect(await readdir(outside)).toEqual(['secret.png'])
    await stillServing()
  })

  it('lists no link of the export folder, even one pointing inside', async () => {
    const { project } = await shown()
    const route = `/api/exports/${project.key}`
    await call(`${route}?name=home.png`, {
      method: 'POST',
      body: 'x',
      headers: { 'content-type': 'image/png' },
    })
    const folder = path.join(dir, 'site/.canvas4agents/exports')
    await writeFile(path.join(dir, 'secret.png'), 'secret')
    await symlink(path.join(dir, 'secret.png'), path.join(folder, 'secret.png'))
    await symlink(path.join(folder, 'home.png'), path.join(folder, 'again.png'))
    const listed = (await (await call(route)).json()) as { exports: { name: string }[] }
    expect(listed.exports.map((item) => item.name)).toEqual(['home.png'])
  })
})

// Only the Studio page (or a page the host allows) may change anything: a page of another site
// can POST to 127.0.0.1 too, with a form's types and no preflight, and Open starts a program.
describe('Studio server origins', () => {
  it('refuses changes without the Studio’s own Origin, or from a form', async () => {
    const { file, project } = await shown()
    const opened: string[] = []
    studio.setOptions({
      workspace,
      appRoot: app,
      openExports: (where) => void opened.push(where),
    })
    await call(`/api/exports/${project.key}?name=a.png`, {
      method: 'POST',
      body: 'x',
      headers: { 'content-type': 'image/png' },
    })
    const open = (how: string, headers: Record<string, string>) =>
      fetch(new URL(`/api/exports/${project.key}/${how}`, studio.url), {
        method: 'POST',
        body: JSON.stringify({ path: '.canvas4agents/exports/a.png' }),
        headers: { 'content-type': 'application/json', ...headers },
      })
    for (const how of ['open', 'reveal']) {
      expect((await open(how, {})).status).toBe(403)
      expect((await open(how, { origin: 'https://example.com' })).status).toBe(403)
      expect((await open(how, { origin: 'null' })).status).toBe(403)
      expect((await open(how, { origin: `http://localhost:${studio.port}` })).status).toBe(403)
    }
    expect(opened).toEqual([])
    expect((await open('open', { origin: new URL(studio.url).origin })).status).toBe(204)
    expect(opened).toHaveLength(1)

    // Any other change: no Origin, another one, or a form's content type.
    const withoutOrigin = await fetch(new URL(`/api/canvases/${file}/artboards/home`, studio.url), {
      method: 'DELETE',
    })
    expect(withoutOrigin.status).toBe(403)
    const form = await call('/api/message', {
      method: 'POST',
      body: JSON.stringify({ type: 'choice' }),
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
    })
    expect(form.status).toBe(415)
    for (const type of ['text/plain', 'application/x-www-form-urlencoded', '']) {
      const saved = await call(`/api/exports/${project.key}?name=b.png`, {
        method: 'POST',
        body: 'x',
        headers: type ? { 'content-type': type } : { 'content-type': '' },
      })
      expect([type, saved.status]).toEqual([type, 415])
    }
    expect(messages).toEqual([])
    expect((await call(`/api/canvases/${file}/artboards/home`)).status).toBe(200)
  })

  it('accepts the origins the host allows', async () => {
    const { file } = await shown()
    studio.setOptions({
      workspace,
      appRoot: app,
      allowedOrigins: () => ['http://localhost:5173/'],
    })
    const rename = (origin: string) =>
      call(`/api/canvases/${file}/artboards/home`, {
        method: 'PATCH',
        body: JSON.stringify({ name: 'Start' }),
        headers: { origin },
      })
    expect((await rename('http://localhost:5173')).status).toBe(200)
    expect((await rename('http://localhost:5174')).status).toBe(403)
    expect((await rename(new URL(studio.url).origin)).status).toBe(200)
  })
})

describe('Studio server on one project', () => {
  // A host whose page belongs to one folder: the page must not learn of the other projects, and
  // with `allowedProjects` no route may read or change them, whatever the page asks.
  let other: { key: string; file: string }

  beforeEach(async () => {
    const project = workspace.open(path.join(dir, 'secret'))
    const main = await project.createFile('Main')
    await main.create([{ name: 'Plan', html: '<h1>Secret plan</h1>' }])
    other = { key: project.key, file: main.key }
  })

  const keys = async (route: string) => {
    const answer = await call(route)
    expect(answer.status).toBe(200)
    const state = (await answer.json()) as { projects: { key: string; directory: string }[] }
    return state.projects.map((project) => project.key)
  }

  it('answers only the project asked for with scope=project', async () => {
    const { project } = await shown()
    expect(await keys('/api/state')).toEqual([project.key, other.key])
    expect(await keys(`/api/state?project=${project.key}&scope=project`)).toEqual([project.key])
    expect(await keys(`/api/state?canvas=${other.key}&file=main&scope=project`)).toEqual([
      other.key,
    ])
    expect(await keys('/api/state?scope=project')).toEqual([project.key])
    expect(await keys('/api/state?project=000000000000&scope=project')).toEqual([])
  })

  it('refuses every route of another project with allowedProjects', async () => {
    const { project, file } = await shown()
    let asked: string | undefined
    studio.setOptions({
      workspace,
      appRoot: app,
      activity: new ActivityHub(),
      openExports: () => {},
      onMessage: (message) => messages.push(message),
      // As a host would: the panel's project, from its own address.
      allowedProjects: (request, url) => {
        asked = request.url
        return url.searchParams.get('panel') === 'none' ? [] : [project.key]
      },
    })

    expect(await keys('/api/state')).toEqual([project.key])
    expect(await keys('/api/state?scope=project')).toEqual([project.key])
    expect(asked).toBe('/api/state?scope=project')
    expect((await call(`/api/state?project=${other.key}`)).status).toBe(403)
    expect((await call(`/api/state?canvas=${other.key}&scope=project`)).status).toBe(403)
    expect(await keys('/api/state?panel=none')).toEqual([])

    const routes: [string, string, unknown?][] = [
      ['GET', `/api/canvases/${other.key}/components`],
      ['POST', `/api/canvases/${other.key}/files`, { name: 'Leak' }],
      ['PATCH', `/api/canvases/${other.key}/files/main`, { name: 'Leak' }],
      ['DELETE', `/api/canvases/${other.key}/files/main`],
      ['PUT', `/api/canvases/${other.key}/open`, { file: 'main' }],
      ['GET', `/api/canvases/${other.file}/artboards/plan`],
      ['GET', `/api/canvases/${other.key}/artboards/plan`],
      ['PUT', `/api/canvases/${other.file}/artboards/plan`, { html: 'x', baseVersion: 'x' }],
      ['PATCH', `/api/canvases/${other.file}/artboards/plan`, { name: 'Leak' }],
      ['DELETE', `/api/canvases/${other.file}/artboards/plan`],
      ['POST', `/api/canvases/${other.file}/artboards`, { name: 'Leak' }],
      ['POST', `/api/canvases/${other.file}/keep`, { id: 'plan' }],
      ['POST', `/api/canvases/${other.file}/restore`, { trash: 'x' }],
      ['GET', `/api/canvases/${other.file}/comments`],
      ['PUT', `/api/canvases/${other.file}/comments`, { comments: [] }],
      ['GET', `/api/canvases/${other.key}/activity`],
      ['POST', `/api/canvases/${other.key}/stop`],
      ['GET', `/api/exports/${other.key}`],
      ['POST', `/api/exports/${other.key}/open`, { path: '.canvas4agents/exports/a.png' }],
      ['POST', `/api/exports/${other.key}/reveal`, { path: '.canvas4agents/exports/a.png' }],
      ['POST', '/api/message', { type: 'files', project: other.key, file: 'main' }],
      // An unknown key is refused the same way: a page cannot probe for projects.
      ['GET', '/api/canvases/000000000000/comments'],
      ['GET', '/api/exports/000000000000'],
    ]
    for (const [method, route, body] of routes) {
      const answer = await call(route, {
        method,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      expect([method, route, answer.status]).toEqual([method, route, 403])
      expect(await answer.json()).toEqual({ error: 'project not allowed' })
    }
    const upload = await call(`/api/exports/${other.key}?name=a.png`, {
      method: 'POST',
      headers: { 'content-type': 'image/png' },
      body: new Uint8Array([1, 2, 3]),
    })
    expect(upload.status).toBe(403)

    // Nothing of the other project changed or leaked.
    const secret = workspace.byKey(other.key)
    await secret?.sync(0)
    expect(secret?.files().map((entry) => entry.slug)).toEqual(['main'])
    expect((await secret?.file('main')?.read('plan'))?.html).toBe('<h1>Secret plan</h1>')
    expect(messages).toEqual([])

    // Its own project works as before, the activity stream included.
    expect((await call(`/api/canvases/${file}/artboards/home`)).status).toBe(200)
    expect((await call(`/api/canvases/${project.key}/components`)).status).toBe(200)
    expect((await call(`/api/exports/${project.key}`)).status).toBe(200)
    const message = await call('/api/message', {
      method: 'POST',
      body: JSON.stringify({ type: 'files', project: project.key, file: 'main' }),
    })
    expect(message.status).toBe(204)
    const stream = new AbortController()
    const activity = await call(`/api/canvases/${project.key}/activity`, {
      signal: stream.signal,
    })
    expect(activity.status).toBe(200)
    expect(activity.headers.get('content-type')).toContain('text/event-stream')
    stream.abort()
  })
})

describe('openerCommand', () => {
  // Not run on a real Windows here: the command line explorer.exe gets is checked as written.
  it('gives explorer the switch bare and the path quoted, as one verbatim argument', () => {
    for (const file of [
      'C:\\Users\\Ana\\My exports\\home.png',
      'C:\\work\\a, b\\home,2x.png',
      'C:\\Users\\José\\Área de trabalho\\ação 日本.png',
      '\\\\server\\share\\out\\a b.png',
    ]) {
      expect(openerCommand(file, 'reveal', 'win32')).toEqual({
        command: 'explorer.exe',
        args: [`/select,"${file}"`],
        verbatim: true,
      })
      expect(openerCommand(file, 'open', 'win32')).toEqual({
        command: 'explorer.exe',
        args: [`"${file}"`],
        verbatim: true,
      })
    }
    // Windows names cannot hold a quote; one would end the quoted path early.
    expect(() => openerCommand('C:\\a"b\\c.png', 'reveal', 'win32')).toThrow()
    expect(() => openerCommand('relative\\c.png', 'open', 'win32')).toThrow()
  })

  it('ends the options of open and gives xdg-open one absolute path', () => {
    const file = '/Users/ana/a, b/-x "quoted" ação.png'
    expect(openerCommand(file, 'reveal', 'darwin')).toEqual({
      command: 'open',
      args: ['-R', '--', file],
    })
    expect(openerCommand(file, 'open', 'darwin')).toEqual({ command: 'open', args: ['--', file] })
    expect(openerCommand(file, 'open', 'linux')).toEqual({ command: 'xdg-open', args: [file] })
    expect(openerCommand(file, 'reveal', 'linux')).toEqual({
      command: 'xdg-open',
      args: ['/Users/ana/a, b'],
    })
    expect(() => openerCommand('-x.png', 'open', 'linux')).toThrow()
    expect(() => openerCommand('-R', 'open', 'darwin')).toThrow()
  })

  // Images from a page end up in the Studio's origin: only an image comes back, with its heights,
  // and nothing named by the page becomes a path.
  it('keeps images of artboards by key, out of the project, and refuses anything else', async () => {
    const { file } = await shown()
    const key = 'a'.repeat(64)
    const route = `/api/canvases/${file}/stills/${key}`
    const image = new Uint8Array([...Buffer.from('RIFF0000WEBPdata')])
    const put = (where: string, body: Uint8Array<ArrayBuffer>, type = 'image/webp') =>
      call(where, { method: 'PUT', body, headers: { 'content-type': type } })
    expect((await call(route)).status).toBe(404)
    expect((await put(`${route}?page=900&height=1200`, image)).status).toBe(204)
    const back = await call(route)
    expect(back.headers.get('content-type')).toBe('image/webp')
    expect(back.headers.get('x-content-type-options')).toBe('nosniff')
    expect([back.headers.get('x-page-height'), back.headers.get('x-height')]).toEqual([
      '900',
      '1200',
    ])
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(image)
    const html = new Uint8Array([...Buffer.from('<script>1</script>')])
    expect((await put(`${route}?page=900&height=1200`, html)).status).toBe(400)
    expect((await put(`${route}?page=900&height=1200`, html, 'text/plain')).status).toBe(415)
    expect((await put(`${route}?page=0&height=1200`, image)).status).toBe(400)
    expect(
      (await put(`/api/canvases/${file}/stills/..%2F..%2Fx?page=9&height=9`, image)).status,
    ).toBe(400)
    const elsewhere = await call(`${route}?page=900&height=1200`, {
      method: 'PUT',
      body: image,
      headers: { 'content-type': 'image/webp', origin: 'https://evil.example' },
    })
    expect(elsewhere.status).toBe(403)
  })
})
