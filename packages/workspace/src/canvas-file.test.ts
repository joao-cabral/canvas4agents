import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { contentVersion } from 'canvas4agents/agent'
import { afterAll as after, describe, expect, it } from 'vitest'
import {
  CanvasFile,
  isArtboardId,
  legacyGroupName,
  MANIFEST,
  parseManifest,
  slug,
} from './canvas-file.js'

const root = await mkdtemp(path.join(tmpdir(), 'c4a canvas-'))
after(() => rm(root, { recursive: true, force: true }))

const project = () => mkdtemp(path.join(root, 'project '))

describe('slug', () => {
  it('keeps letters and digits, folds accents and joins the rest with dashes', () => {
    expect(slug('Página de Preço #2!')).toBe('pagina-de-preco-2')
  })

  it('falls back when nothing is left, and never ends in a dash after cutting', () => {
    expect(slug('***')).toBe('artboard')
    const value = slug(`${'a'.repeat(39)} b`)
    expect(value.length <= 40 && !value.endsWith('-')).toBeTruthy()
  })
})

describe('isArtboardId', () => {
  it('takes file names and one folder level of the old layout', () => {
    for (const id of ['home', 'pricing-card-bold', 'pricing-mxsck2e8/bold', 'v1.2'])
      expect(isArtboardId(id)).toBeTruthy()
  })

  it('refuses paths that climb, hide or nest', () => {
    for (const id of ['../x', 'a/../b', '.hidden', 'a/.b', 'a/b/c', '', 'a\\b', 'x.', '/abs', 3]) {
      expect(isArtboardId(id)).toBe(false)
    }
  })
})

describe('parseManifest', () => {
  it('keeps valid entries once and drops the rest', () => {
    const artboards = parseManifest({
      version: 1,
      artboards: [
        { id: 'a', name: 'A', group: 'G', width: 480, createdAt: 5 },
        { id: 'A', name: 'duplicate' },
        { id: '../x', name: 'escape' },
        { id: 'b', width: 10 },
        null,
      ],
    })
    expect(artboards).toEqual([
      { id: 'a', name: 'A', group: 'G', width: 480, createdAt: 5 },
      { id: 'b', name: 'b', createdAt: 0 },
    ])
    expect(parseManifest('nope')).toEqual([])
  })
})

describe('legacyGroupName', () => {
  it('drops the time suffix of old board folders', () => {
    expect(legacyGroupName('pricing-card-mxsck2e8')).toBe('Pricing card')
    expect(legacyGroupName('hero')).toBe('Hero')
  })
})

describe('CanvasFile', () => {
  it('creates a group of variations next to each other, with files and a manifest', async () => {
    const directory = await project()
    const canvas = new CanvasFile(directory, '.canvas4agents')
    await canvas.create([{ name: 'Home', html: '<h1>home</h1>' }], undefined, 1)
    const created = await canvas.create(
      [
        { name: 'Minimal', html: '<p>minimal</p>', width: 480 },
        { name: 'Bold', html: '<p>bold</p>' },
      ],
      'Pricing card',
      2,
    )

    expect(created.map((artboard) => artboard.id)).toEqual([
      'pricing-card-minimal',
      'pricing-card-bold',
    ])
    expect(canvas.list().map((artboard) => artboard.id)).toEqual([
      'home',
      'pricing-card-minimal',
      'pricing-card-bold',
    ])
    const folder = path.join(directory, '.canvas4agents')
    expect((await readdir(folder)).sort()).toEqual([
      MANIFEST,
      'home.html',
      'pricing-card-bold.html',
      'pricing-card-minimal.html',
    ])
    const manifest = JSON.parse(await readFile(path.join(folder, MANIFEST), 'utf8'))
    expect(manifest.artboards[1]).toEqual({
      id: 'pricing-card-minimal',
      name: 'Minimal',
      group: 'Pricing card',
      width: 480,
      createdAt: 2,
    })
    const document = await canvas.read('pricing-card-bold')
    expect(document?.html).toBe('<p>bold</p>')
    expect(document?.editedBy).toBe('agent')
  })

  it('makes repeated names unique', async () => {
    const canvas = new CanvasFile(await project(), 'designs')
    const created = await canvas.create([
      { name: 'Hero', html: 'a' },
      { name: 'hero', html: 'b' },
    ])
    await canvas.create([{ name: 'Hero', html: 'c' }])
    expect([...created.map((artboard) => artboard.id), canvas.list()[2]?.id]).toEqual([
      'hero',
      'hero-2',
      'hero-3',
    ])
  })

  it('places new artboards right after another one, and renames them in the manifest', async () => {
    const directory = await project()
    const canvas = new CanvasFile(directory, 'designs')
    await canvas.create([
      { name: 'One', html: '1' },
      { name: 'Two', html: '2' },
    ])
    const [copy] = await canvas.create([{ name: 'One copy', html: '1' }], undefined, 3, {
      after: 'one',
      editedBy: 'human',
    })
    expect(canvas.list().map((artboard) => artboard.id)).toEqual(['one', 'one-copy', 'two'])
    expect((await canvas.read('one-copy'))?.editedBy).toBe('human')

    expect((await canvas.rename(copy?.id ?? '', '  Three  '))?.name).toBe('Three')
    expect(await canvas.rename('one', ' ')).toBe(undefined)
    expect(await canvas.rename('missing', 'x')).toBe(undefined)
    const manifest = JSON.parse(await readFile(path.join(directory, 'designs', MANIFEST), 'utf8'))
    expect(
      manifest.artboards.map((artboard: { id: string; name: string }) => [
        artboard.id,
        artboard.name,
      ]),
    ).toEqual([
      ['one', 'One'],
      ['one-copy', 'Three'],
      ['two', 'Two'],
    ])
  })

  it('writes only at the base version or at a version the writer has seen', async () => {
    const canvas = new CanvasFile(await project(), 'designs')
    await canvas.create([{ name: 'A', html: 'one' }])
    const one = contentVersion('one')

    expect(await canvas.write('a', 'two', { baseVersion: one, editedBy: 'human' })).toEqual({
      ok: true,
      version: contentVersion('two'),
    })
    const stale = await canvas.write('a', 'three', { baseVersion: one, editedBy: 'human' })
    expect(stale.ok).toBe(false)
    expect(!stale.ok && stale.current?.html).toBe('two')
    expect(
      (
        await canvas.write('a', 'three', {
          baseVersion: one,
          accept: [contentVersion('two')],
          editedBy: 'human',
        })
      ).ok,
    ).toBe(true)
    expect((await canvas.write('a', 'three', { baseVersion: 'old', editedBy: 'human' })).ok).toBe(
      true,
    )
    expect((await canvas.read('a'))?.editedBy).toBe('human')
    expect(await canvas.write('missing', 'x', { editedBy: 'agent' })).toEqual({ ok: false })
  })

  it('serves the agent contract over the files', async () => {
    const canvas = new CanvasFile(await project(), 'designs')
    await canvas.create([{ name: 'A', html: '<h1>Old</h1>' }])
    const store = canvas.store()
    const [info] = await store.list()
    expect(info?.id).toBe('a')
    expect(info?.bytes).toBe('<h1>Old</h1>'.length)
    const put = await store.put('a', '<h1>New</h1>', {
      baseVersion: info?.version ?? '',
      editedBy: 'agent',
    })
    expect(put.ok).toBe(true)
    expect((await store.get('a'))?.editedBy).toBe('agent')
  })

  it('lists the old <board>/<variation>.html layout and loose files, keeping manifest order', async () => {
    const directory = await project()
    const folder = path.join(directory, 'designs')
    await mkdir(path.join(folder, 'pricing-card-mxsck2e8'), { recursive: true })
    await writeFile(path.join(folder, 'pricing-card-mxsck2e8', 'bold.html'), 'b')
    await writeFile(path.join(folder, 'pricing-card-mxsck2e8', 'minimal.html'), 'm')
    await writeFile(path.join(folder, '.loose.html.x.tmp'), 'temp')
    await writeFile(path.join(folder, 'loose.html'), 'l')
    await writeFile(
      path.join(folder, MANIFEST),
      JSON.stringify({
        artboards: [
          { id: 'loose', name: 'Loose one' },
          { id: 'gone', name: 'Gone' },
        ],
      }),
    )

    const canvas = new CanvasFile(directory, 'designs')
    expect(await canvas.exists()).toBe(true)
    expect(canvas.list().map(({ id, name, group }) => ({ id, name, group }))).toEqual([
      { id: 'loose', name: 'Loose one', group: undefined },
      { id: 'pricing-card-mxsck2e8/bold', name: 'bold', group: 'Pricing card' },
      { id: 'pricing-card-mxsck2e8/minimal', name: 'minimal', group: 'Pricing card' },
    ])
    expect((await canvas.read('pricing-card-mxsck2e8/bold'))?.html).toBe('b')
    const states = await canvas.state()
    expect(states[1]?.version).toBe(contentVersion('b'))

    // Deleting one adopts the rest into the manifest; the old folder goes with its last file.
    expect(await canvas.remove('pricing-card-mxsck2e8/bold')).toBe(true)
    const manifest = JSON.parse(await readFile(path.join(folder, MANIFEST), 'utf8'))
    expect(manifest.artboards.map((artboard: { id: string }) => artboard.id)).toEqual([
      'loose',
      'pricing-card-mxsck2e8/minimal',
    ])
    expect(await canvas.remove('pricing-card-mxsck2e8/minimal')).toBe(true)
    expect((await readdir(folder)).sort()).toEqual(['.loose.html.x.tmp', MANIFEST, 'loose.html'])
    expect(await canvas.remove('missing')).toBe(false)
  })

  it('finds nothing in a folder without designs, and keeps comments', async () => {
    const canvas = new CanvasFile(await project(), '.canvas4agents')
    expect(await canvas.exists()).toBe(false)
    expect(await canvas.comments()).toEqual([])
    await canvas.saveComments([{ id: 'c1' }])
    expect(await canvas.comments()).toEqual([{ id: 'c1' }])
  })

  it("adds the assistant's reply to a saved comment", async () => {
    const canvas = new CanvasFile(await project(), '.canvas4agents')
    await canvas.saveComments([
      { id: 'c1', artboardId: 'home', body: 'Bigger', replies: [] },
      { id: 'c2', artboardId: 'home', body: 'Other' },
    ])
    expect(await canvas.replyComment('c1', 'Done')).toBe(true)
    expect(await canvas.replyComment('nope', 'Done')).toBe(false)
    const [first, second] = await canvas.liveComments()
    expect(first?.replies).toEqual([{ author: 'assistant', authorName: null, body: 'Done' }])
    expect(second?.replies).toEqual([])
    const saved = (await canvas.comments()) as { replies?: { id?: string; createdAt?: string }[] }[]
    expect(saved[0]?.replies?.[0]).toMatchObject({
      id: expect.any(String),
      createdAt: expect.any(String),
    })
  })
})
