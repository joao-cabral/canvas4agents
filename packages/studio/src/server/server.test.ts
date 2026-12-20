// @vitest-environment node
/// <reference types="node" />
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Workspace } from '@canvas4agents/workspace'
import { ActivityHub, DesignFindings } from 'canvas4agents/agent'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { type StudioServer, startStudioServer, studioUrl } from './index.js'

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

const call = (route: string, init: RequestInit = {}) =>
  fetch(new URL(route, studio.url), {
    ...init,
    headers: { 'content-type': 'application/json', ...init.headers },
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
    const save = (name: string, body: string, origin?: string) =>
      fetch(new URL(`${route}?name=${encodeURIComponent(name)}`, studio.url), {
        method: 'POST',
        body,
        ...(origin ? { headers: { origin } } : {}),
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
      for (let tries = 0; tries < 50 && !written; tries++) {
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
