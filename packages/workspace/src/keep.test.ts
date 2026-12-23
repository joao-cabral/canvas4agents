// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { apply, describe as outline, read } from 'canvas4agents/agent'
import { afterAll, describe, expect, it } from 'vitest'
import { COMMENTS } from './canvas-file.js'
import { openProject, Project, TRASH_FOLDER } from './project.js'
import { Trash } from './trash.js'

// "Keep this" deletes the other proposals of a group, and Undo must bring them back where they
// were, also after the process restarts (the trash is on disk). The project is the agent's
// CollectionStore: an agent working on a file through it must write the file on disk.

const root = await mkdtemp(path.join(tmpdir(), 'c4a keep-'))
afterAll(() => rm(root, { recursive: true, force: true }))
const folder = () => mkdtemp(path.join(root, 'repo '))

describe('keep and restore', () => {
  it('keeps one proposal, trashes the others on disk and puts them back after a restart', async () => {
    const directory = await folder()
    const project = await openProject(directory)
    const [main] = project.files()
    if (!main) throw new Error('no file')
    await main.create([{ name: 'Before', html: '<p>before</p>' }])
    const proposals = await main.create(
      [
        { name: 'Proposal A', html: '<h1>A</h1>' },
        { name: 'Proposal B', html: '<h1>B</h1>' },
        { name: 'Proposal C', html: '<h1>C</h1>' },
      ],
      'Hero',
    )
    await main.create([{ name: 'After', html: '<p>after</p>' }])
    const order = main.list().map((artboard) => artboard.id)

    const result = await main.keep(proposals[1]?.id ?? '')
    if (!result.ok) throw new Error(result.error)
    expect(result.kept.name).toBe('Proposal B')
    expect(result.removed.map((artboard) => artboard.name)).toEqual(['Proposal A', 'Proposal C'])
    expect(main.list().map((artboard) => artboard.name)).toEqual(['Before', 'Proposal B', 'After'])
    expect(await readdir(path.join(project.root, TRASH_FOLDER))).toHaveLength(1)

    // A new process: the same folder, read again.
    const again = new Project(directory)
    await again.sync(0)
    const file = again.file('main')
    if (!file) throw new Error('no file')
    expect(await again.files()[0]?.restore('nope')).toBeUndefined()
    expect(await file.restore(result.trash)).toEqual(result.removed.map((artboard) => artboard.id))
    expect(file.list().map((artboard) => artboard.id)).toEqual(order)
    expect((await file.read(proposals[2]?.id ?? ''))?.html).toBe('<h1>C</h1>')
    // Undone once: the trash no longer has it.
    expect(await file.restore(result.trash)).toBeUndefined()
  })

  // The current design sits next to its proposals, maybe in their group (a second round starts
  // from a kept proposal): a keep must never delete it unless the person asked.
  it('keeps the current design unless asked, and undoes both', async () => {
    const directory = await folder()
    const project = await openProject(directory)
    const [main] = project.files()
    if (!main) throw new Error('no file')
    const [home] = await main.create([{ name: 'Home', html: 'home' }], 'Hero')
    const basedOn = home?.id ?? ''
    const [a, b] = await main.create(
      [
        { name: 'A', html: 'a', basedOn, caption: '  Fewer\n words. ' },
        { name: 'B', html: 'b', basedOn },
      ],
      'Hero',
    )
    expect(a?.caption).toBe('Fewer words.')
    const before = main.list()

    const first = await main.keep(a?.id ?? '')
    if (!first.ok) throw new Error(first.error)
    expect(first.replaced).toBeUndefined()
    expect(main.list().map((artboard) => artboard.id)).toEqual([basedOn, a?.id])
    // The choice is made: nothing shows as current any more.
    expect(main.get(a?.id ?? '')?.basedOn).toBeUndefined()

    const again = new Project(directory)
    await again.sync(0)
    const file = again.file('main')
    if (!file) throw new Error('no file')
    await file.restore(first.trash)
    expect(file.list()).toEqual(before)

    const second = await file.keep(b?.id ?? '', { replaceCurrent: true })
    if (!second.ok) throw new Error(second.error)
    expect(second.replaced?.id).toBe(basedOn)
    expect(second.removed.map((artboard) => artboard.id)).toEqual([a?.id])
    expect(file.list().map((artboard) => artboard.id)).toEqual([b?.id])
    await file.restore(second.trash)
    expect(file.list()).toEqual(before)
    expect((await file.read(basedOn))?.html).toBe('home')
  })

  it('changes and removes a caption, on disk', async () => {
    const directory = await folder()
    const project = await openProject(directory)
    const [main] = project.files()
    if (!main) throw new Error('no file')
    const [a] = await main.create([{ name: 'A', html: 'a' }])
    const id = a?.id ?? ''
    expect((await main.setCaption(id, 'x'.repeat(400)))?.caption).toHaveLength(280)
    const again = new Project(directory)
    await again.sync(0)
    await again.file('main')?.sync(0)
    expect(again.file('main')?.get(id)?.caption).toHaveLength(280)
    expect(await main.setCaption(id, ' ')).not.toHaveProperty('caption')
    expect(await main.setCaption('nope', 'x')).toBeUndefined()
  })

  it('answers why when there is nothing to keep', async () => {
    const project = await openProject(await folder())
    const [main] = project.files()
    if (!main) throw new Error('no file')
    const [alone] = await main.create([{ name: 'Alone', html: 'x' }])
    const [only] = await main.create([{ name: 'Only', html: 'y' }], 'Solo')
    expect(await main.keep(alone?.id ?? '')).toEqual({ ok: false, error: 'not_a_proposal' })
    expect(await main.keep(only?.id ?? '')).toEqual({ ok: false, error: 'no_other_proposal' })
  })

  it('restores only into the file the artboards came from', async () => {
    const project = await openProject(await folder())
    const landing = await project.createFile('Landing')
    const [first] = await landing.create(
      [
        { name: 'A', html: 'a' },
        { name: 'B', html: 'b' },
      ],
      'Hero',
    )
    const result = await landing.keep(first?.id ?? '')
    if (!result.ok) throw new Error(result.error)
    expect(await project.files()[0]?.restore(result.trash)).toBeUndefined()
    expect(await landing.restore(result.trash)).toHaveLength(1)
  })

  it('keeps the latest removals only', async () => {
    const trash = new Trash(path.join(await folder(), '.trash'), { limit: 2 })
    const first = await trash.put('main', [], { now: 1000 })
    await trash.put('main', [], { now: 2000 })
    const last = await trash.put('main', [], { now: 3000 })
    const kept = await trash.list()
    expect(kept).toHaveLength(2)
    expect(kept).not.toContain(first)
    expect(kept.at(-1)).toBe(last)
    expect(await trash.take('../../etc/passwd')).toBeUndefined()
  })
})

describe('the project as a CollectionStore', () => {
  it('lists files as collections and writes through the agent contract to disk', async () => {
    const directory = await folder()
    const project = await openProject(directory)
    const main = project.files()[0]
    if (!main) throw new Error('no file')
    await main.create([{ name: 'Home', html: '<h1 id="t">Home</h1>' }])
    expect(await project.create('Landing page')).toMatchObject({
      slug: 'landing-page',
      name: 'Landing page',
      count: 0,
    })
    expect(
      (await project.collections()).map(({ slug, name, count }) => [slug, name, count]),
    ).toEqual([
      ['main', 'Main', 1],
      ['landing-page', 'Landing page', 0],
    ])

    const store = await project.collection('MAIN')
    if (!store) throw new Error('no collection')
    const id = main.list()[0]?.id ?? ''
    const current = await read(store, id)
    if (!current.ok) throw new Error(current.message)
    expect(outline(current.html).text).toContain('Home')
    const result = await apply(store, id, [{ op: 'setText', selector: '#t', content: 'Agent' }], {
      baseVersion: current.version,
    })
    expect(result).toMatchObject({ status: 'ok' })
    expect((await main.read(id))?.editedBy).toBe('agent')
    expect((await main.read(id))?.html).toContain('Agent')
    expect(await project.collection('nope')).toBeUndefined()
  })

  it('gives the saved comments as an agent reads them', async () => {
    const project = await openProject(await folder())
    const landing = await project.createFile('Landing')
    await writeFile(
      path.join(landing.root, COMMENTS),
      JSON.stringify([
        {
          id: 'c1',
          artboardId: 'home',
          path: '0.1',
          target: { tag: 'h1', text: 'Hi' },
          body: 'Shorter',
          authorName: 'Ana',
          createdAt: '2026-01-01T00:00:00.000Z',
          resolvedAt: null,
          replies: [{ author: 'assistant', authorName: null, body: 'Done' }],
        },
        { nope: true },
      ]),
    )
    expect(await landing.liveComments()).toEqual([
      {
        id: 'c1',
        documentId: 'home',
        collection: 'landing',
        nodeId: '0.1',
        target: { tag: 'h1', text: 'Hi' },
        body: 'Shorter',
        authorName: 'Ana',
        createdAt: '2026-01-01T00:00:00.000Z',
        resolved: false,
        replies: [{ author: 'assistant', authorName: null, body: 'Done' }],
      },
    ])
  })
})
