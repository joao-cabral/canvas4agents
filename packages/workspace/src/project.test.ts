import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll as after, describe, expect, it } from 'vitest'
import { canvasKey, fileKey, MANIFEST } from './canvas-file.js'
import {
  FILES_FOLDER,
  FILES_INDEX,
  isFileSlug,
  Project,
  parseFilesIndex,
  STAGING,
  titleOf,
  Workspace,
} from './project.js'

const root = await mkdtemp(path.join(tmpdir(), 'c4a project-'))
after(() => rm(root, { recursive: true, force: true }))

const folder = () => mkdtemp(path.join(root, 'repo '))

/** A designs folder of the old single-canvas layout: artboards, a group, widths, comments, an old board. */
async function oldLayout(directory: string) {
  const designs = path.join(directory, 'designs')
  await mkdir(path.join(designs, 'pricing-mxsck2e8'), { recursive: true })
  await mkdir(path.join(designs, 'files'), { recursive: true })
  await writeFile(path.join(designs, 'home.html'), '<h1>home</h1>')
  await writeFile(path.join(designs, 'hero-calm.html'), '<h1>calm</h1>')
  await writeFile(path.join(designs, 'pricing-mxsck2e8', 'bold.html'), 'bold')
  // An old board that happens to be called "files": HTML files directly inside.
  await writeFile(path.join(designs, 'files', 'one.html'), 'one')
  await writeFile(path.join(designs, 'notes.txt'), 'not a design')
  await writeFile(
    path.join(designs, MANIFEST),
    JSON.stringify({
      version: 1,
      artboards: [
        { id: 'home', name: 'Home', createdAt: 1 },
        { id: 'hero-calm', name: 'Calm', group: 'Hero', width: 480, createdAt: 2 },
      ],
    }),
  )
  await writeFile(
    path.join(designs, 'comments.json'),
    JSON.stringify([{ id: 'c1', artboardId: 'home' }]),
  )
  return designs
}

describe('file slugs and the index', () => {
  it('takes lowercase slugs and reads valid entries once', () => {
    for (const value of ['main', 'landing-page', 'a1']) expect(isFileSlug(value)).toBeTruthy()
    for (const value of ['Main', '-a', 'a-', '../x', '', 'a/b', 3])
      expect(isFileSlug(value)).toBe(false)
    expect(titleOf('landing-page')).toBe('Landing page')
    expect(
      parseFilesIndex({
        files: [
          { slug: 'main', name: ' Main ', createdAt: 1 },
          { slug: 'main' },
          { slug: 'Bad' },
          { slug: 'x' },
        ],
        open: 'x',
      }),
    ).toEqual({
      files: [
        { slug: 'main', name: 'Main', createdAt: 1 },
        { slug: 'x', name: 'X', createdAt: 0 },
      ],
      open: 'x',
    })
    expect(parseFilesIndex(null)).toEqual({ files: [] })
  })
})

describe('Project', () => {
  it('moves the old single canvas into the file "Main" without losing anything', async () => {
    const directory = await folder()
    const designs = await oldLayout(directory)
    const project = new Project(directory, 'designs')
    await project.sync(0)

    const [main] = project.files()
    expect(project.files().length).toBe(1)
    expect(main?.fileName).toBe('Main')
    expect(main?.root).toBe(path.join(designs, FILES_FOLDER, 'main'))
    expect(main?.key).toBe(fileKey(directory, 'main'))
    await main?.sync(0)
    expect(main?.list().map(({ id, name, group, width }) => ({ id, name, group, width }))).toEqual([
      { id: 'home', name: 'Home', group: undefined, width: undefined },
      { id: 'hero-calm', name: 'Calm', group: 'Hero', width: 480 },
      { id: 'files/one', name: 'one', group: 'Files', width: undefined },
      { id: 'pricing-mxsck2e8/bold', name: 'bold', group: 'Pricing', width: undefined },
    ])
    expect((await main?.read('files/one'))?.html).toBe('one')
    expect(await main?.comments()).toEqual([{ id: 'c1', artboardId: 'home' }])
    // Only what belonged to the canvas moved; the rest stays where it was.
    expect((await readdir(designs)).sort()).toEqual([FILES_FOLDER, FILES_INDEX, 'notes.txt'])
    const index = JSON.parse(await readFile(path.join(designs, FILES_INDEX), 'utf8'))
    expect(
      index.files.map((entry: { slug: string; name: string }) => [entry.slug, entry.name]),
    ).toEqual([['main', 'Main']])
    expect(index.open).toBe('main')

    // Again: nothing to do, nothing changes.
    const again = new Project(directory, 'designs')
    await again.sync(0)
    expect(again.files().map((file) => file.slug)).toEqual(['main'])
    expect((await readdir(path.join(designs, FILES_FOLDER))).sort()).toEqual(['main'])
  })

  it('finishes a migration cut short, from its staging folder', async () => {
    const directory = await folder()
    const designs = await oldLayout(directory)
    // As if the last run stopped after moving two entries.
    await mkdir(path.join(designs, STAGING))
    for (const name of ['home.html', MANIFEST]) {
      await writeFile(path.join(designs, STAGING, name), await readFile(path.join(designs, name)))
      await rm(path.join(designs, name))
    }
    const project = new Project(directory, 'designs')
    await project.sync(0)
    const main = project.file('Main')
    await main?.sync(0)
    expect(
      main
        ?.list()
        .map((artboard) => artboard.id)
        .slice(0, 2),
    ).toEqual(['home', 'hero-calm'])
    expect((await readdir(designs)).includes(STAGING)).toBe(false)
  })

  it('starts with "Main" in an empty folder and writes nothing until a file is made', async () => {
    const directory = await folder()
    const project = new Project(directory, 'designs')
    await project.sync(0)
    expect(project.files().map((file) => [file.slug, file.fileName])).toEqual([['main', 'Main']])
    expect(await project.exists()).toBe(false)
    expect(await readdir(directory)).toEqual([])
    await project.files()[0]?.create([{ name: 'Home', html: 'h' }])
    expect(await project.exists()).toBe(true)
    expect((await project.recent()).slug).toBe('main')
  })

  it('makes, copies, renames and deletes files, and remembers the one the editor shows', async () => {
    const directory = await folder()
    const project = new Project(directory, 'designs')
    const main = (await project.recent()) ?? project.files()[0]
    await main.create([{ name: 'Home', html: 'h' }])
    await main.saveComments([{ id: 'c1', artboardId: 'home' }])

    const landing = await project.createFile('Landing')
    expect(landing.slug).toBe('landing')
    expect(await project.createFile('landing')).toBe(landing)
    const copy = await project.createFile('Main copy', { from: 'main' })
    await copy.sync(0)
    expect(copy.list().map((artboard) => artboard.id)).toEqual(['home'])
    expect(await copy.comments()).toEqual([{ id: 'c1', artboardId: 'home' }])
    expect(project.files().map((file) => file.slug)).toEqual(['main', 'main-copy', 'landing'])

    expect((await project.renameFile('landing', ' Marketing '))?.fileName).toBe('Marketing')
    expect(project.file('marketing')?.slug).toBe('landing')
    expect(project.file('LANDING')?.slug).toBe('landing')
    await expect(project.renameFile('landing', 'main')).rejects.toThrow(/Another file/)

    expect(await project.setOpen('landing')).toBe(true)
    expect(project.defaultSlug()).toBe('landing')
    expect(await project.setOpen('nope')).toBe(false)
    expect(await project.deleteFile('landing')).toBe(true)
    expect(project.defaultSlug()).toBe('main')
    expect(await project.deleteFile('landing')).toBe(false)
    await project.deleteFile('main-copy')
    await expect(project.deleteFile('main')).rejects.toThrow(/last/)

    // Another instance reads the same files and order back.
    const again = new Project(directory, 'designs')
    await again.sync(0)
    expect(again.files().map((file) => [file.slug, file.fileName])).toEqual([['main', 'Main']])
  })
})

describe('Workspace', () => {
  it('keeps one project per folder, found by a stable key, and files by theirs', async () => {
    const directory = await folder()
    const workspace = new Workspace({ folder: 'designs' })
    const project = workspace.open(directory)
    expect(workspace.open(`${directory}/`)).toBe(project)
    expect(project.key).toBe(canvasKey(directory))
    expect(project.key).toMatch(/^[0-9a-f]{12}$/)
    expect(workspace.byKey(project.key)).toBe(project)
    expect(workspace.byKey('000000000000')).toBe(undefined)
    const landing = await project.createFile('Landing')
    expect((await workspace.fileByKey(landing.key))?.file).toBe(landing)
    expect(landing.key).not.toBe(project.key)
    expect(await workspace.fileByKey('000000000000')).toBe(undefined)
  })
})
