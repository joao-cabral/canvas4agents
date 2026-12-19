import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AgentEvent } from 'canvas4agents/agent'
import { afterAll as after, describe, expect, it } from 'vitest'
import { Project } from './project.js'
import { projectIndex as canvasIndex, indexChanges as changes } from './project-index.js'

const root = await mkdtemp(path.join(tmpdir(), 'c4a overview-'))
after(() => rm(root, { recursive: true, force: true }))

describe('canvasIndex', () => {
  it('lists files, artboards qualified by file and the components of the Components file', async () => {
    const project = new Project(await mkdtemp(path.join(root, 'repo ')), 'designs')
    await project.files()[0]?.create([{ name: 'Home', html: '<h1>Home</h1>' }])
    const landing = await project.createFile('Landing')
    await landing.create([{ name: 'A', html: 'a' }], 'Hero')
    const library = await project.createFile('Components')
    await library.create([
      {
        name: 'Buttons',
        html: '<main><button data-component="Button" data-variant="primary" class="btn">Go</button></main>',
      },
    ])

    const index = await canvasIndex(project, { shown: 'landing', busy: true })
    expect(index.key).toBe(project.key)
    expect(index.file).toBe('landing')
    expect(index.busy).toBe(true)
    expect(index.files.map((file) => [file.slug, file.name, file.count])).toEqual([
      ['main', 'Main', 1],
      ['landing', 'Landing', 1],
      ['components', 'Components', 1],
    ])
    expect(
      index.artboards.map((artboard) => [
        artboard.id,
        artboard.name,
        artboard.file,
        artboard.group,
      ]),
    ).toEqual([
      ['main:home', 'Home', 'main', undefined],
      ['landing:hero-a', 'A', 'landing', 'Hero'],
      ['components:buttons', 'Buttons', 'components', undefined],
    ])
    expect(index.components).toEqual([
      {
        name: 'Button',
        variant: 'primary',
        artboard: 'components:buttons',
        html: '<button data-component="Button" data-variant="primary" class="btn">Go</button>',
      },
    ])
  })

  it("uses the project's default file when the editor shows none or a missing one", async () => {
    const project = new Project(await mkdtemp(path.join(root, 'repo ')), 'designs')
    const index = await canvasIndex(project, { shown: 'nope' })
    expect(index.file).toBe('main')
    expect(index.busy).toBe(false)
    expect(index.artboards).toEqual([])
    expect(index.components).toEqual([])
  })
})

describe('changes', () => {
  const event = (patch: Partial<AgentEvent>): AgentEvent => ({
    id: 1,
    project: 'c',
    action: 'edit',
    label: 'Editing',
    at: 0,
    phase: 'end',
    ok: true,
    ...patch,
  })

  it('counts turn status and artboards written, not reads or calls in progress', () => {
    expect(changes({ type: 'status', status: { busy: true, canStop: false } })).toBe(true)
    expect(changes({ type: 'agent', event: event({}) })).toBe(true)
    expect(changes({ type: 'agent', event: event({ action: 'create' }) })).toBe(true)
    expect(changes({ type: 'agent', event: event({ action: 'read' }) })).toBe(false)
    expect(changes({ type: 'agent', event: event({ phase: 'start' }) })).toBe(false)
    expect(changes({ type: 'agent', event: event({ ok: false }) })).toBe(false)
  })
})
