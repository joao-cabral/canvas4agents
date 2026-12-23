import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import {
  ArrangeError,
  type CanvasTool,
  createCanvasTools,
  layoutRows,
  type ToolActivity,
} from 'canvas4agents/agent'
import { afterEach, describe, expect, it } from 'vitest'
import { CanvasFile, MANIFEST, parseManifest } from './canvas-file.js'
import { Project } from './project.js'
import { toolProject } from './tool-project.js'

const folders: string[] = []
const temporary = async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'c4a-arrange-'))
  folders.push(folder)
  return folder
}
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true })
})

const page = (text: string) => `<!doctype html><h1>${text}</h1>`
const grid = (items: Parameters<typeof layoutRows>[0]) =>
  layoutRows(items).map(
    (row) =>
      `${row.name ?? '-'}: ${row.cells.map((cell) => `${cell.item.id}@${cell.column}`).join(' ')}`,
  )

describe('CanvasFile layout', () => {
  it('reads rows and columns from the manifest, and a manifest without them as one row', () => {
    expect(
      parseManifest({
        artboards: [
          { id: 'a', name: 'A' },
          { id: 'b', name: 'B', row: '  Row 2 ', column: 3 },
          { id: 'c', name: 'C', row: '', column: 1.5 },
          { id: 'd', name: 'D', column: 1 },
        ],
      }),
    ).toEqual([
      { id: 'a', name: 'A', createdAt: 0 },
      { id: 'b', name: 'B', row: 'Row 2', column: 3, createdAt: 0 },
      { id: 'c', name: 'C', createdAt: 0 },
      { id: 'd', name: 'D', createdAt: 0 },
    ])
  })

  it('arranges with the version check and keeps the layout in the manifest', async () => {
    const directory = await temporary()
    const file = new CanvasFile(directory, 'canvas')
    await file.create(
      [
        { name: 'Cover', html: page('Cover') },
        { name: 'A', html: page('A') },
        { name: 'A2', html: page('A2') },
      ],
      undefined,
      1,
    )
    const html = await readFile(path.join(directory, 'canvas', 'a.html'), 'utf8')
    const base = file.layoutVersion()
    const done = await file.arrange([{ op: 'move', artboards: ['a2'], below: 'a' }], {
      baseVersion: base,
    })
    expect(done.ok).toBe(true)
    expect(grid(done.artboards)).toEqual(['-: cover@1 a@2', 'Row 2: a2@2'])
    // The HTML is untouched; the manifest keeps the row and the anchor.
    expect(await readFile(path.join(directory, 'canvas', 'a.html'), 'utf8')).toBe(html)
    const manifest = JSON.parse(await readFile(path.join(directory, 'canvas', MANIFEST), 'utf8'))
    expect(manifest.artboards.at(-1)).toMatchObject({ id: 'a2', row: 'Row 2', column: 2 })
    // Read again from disk: the same layout.
    const again = new CanvasFile(directory, 'canvas')
    await again.sync(0)
    expect(grid(again.list())).toEqual(['-: cover@1 a@2', 'Row 2: a2@2'])

    // A stale version moves nothing.
    const stale = await file.arrange([{ op: 'moveRow', row: 2, to: 1 }], { baseVersion: base })
    expect(stale).toMatchObject({ ok: false, version: done.version })
    expect(grid(file.list())).toEqual(['-: cover@1 a@2', 'Row 2: a2@2'])

    // A bad move throws and moves nothing either.
    await expect(
      file.arrange([{ op: 'move', artboards: ['nope'], row: 1 }], { baseVersion: done.version }),
    ).rejects.toThrow(ArrangeError)
    expect(file.layoutVersion()).toBe(done.version)
  })

  it('places new artboards at once, and refuses a bad place before writing anything', async () => {
    const directory = await temporary()
    const file = new CanvasFile(directory, 'canvas')
    await file.create([
      { name: 'A', html: page('A') },
      { name: 'B', html: page('B') },
    ])
    const created = await file.create(
      [
        { name: 'A2', html: page('A2') },
        { name: 'B2', html: page('B2') },
      ],
      'Next',
      Date.now(),
      { place: { below: 'a' } },
    )
    expect(created.map((artboard) => artboard.row)).toEqual(['Row 2', 'Row 2'])
    expect(grid(file.list())).toEqual(['-: a@1 b@2', 'Row 2: next-a2@1 next-b2@2'])

    await expect(
      file.create([{ name: 'C', html: page('C') }], undefined, Date.now(), {
        place: { below: 'nope' },
      }),
    ).rejects.toThrow('No artboard "nope"')
    await expect(readFile(path.join(directory, 'canvas', 'c.html'), 'utf8')).rejects.toThrow()
    expect(file.list()).toHaveLength(4)
  })

  it('puts a copy made after an artboard in that artboard’s row', async () => {
    const directory = await temporary()
    const file = new CanvasFile(directory, 'canvas')
    await file.create([
      { name: 'A', html: page('A') },
      { name: 'B', html: page('B') },
    ])
    await file.arrange([{ op: 'move', artboards: ['b'], row: 'Mobile' }])
    await file.create([{ name: 'B copy', html: page('B') }], undefined, Date.now(), {
      after: 'b',
      editedBy: 'human',
    })
    expect(grid(file.list())).toEqual(['-: a@1', 'Mobile: b@1 b-copy@2'])
  })
})

describe('canvas_arrange and the layout tools', () => {
  const setup = async () => {
    const directory = await temporary()
    const events: ToolActivity[] = []
    const tools = createCanvasTools({
      project: toolProject(new Project(directory), { designContext: false }),
      onActivity: (event) => events.push(event),
    })
    const run = (name: string, input: object) =>
      (tools.find((tool) => tool.name === name) as CanvasTool).run(input)
    await run('canvas_create', {
      file: 'Main',
      group: 'Cover',
      artboards: [
        { name: 'A', html: page('A') },
        { name: 'B', html: page('B') },
      ],
    })
    await run('canvas_create', { file: 'Main', artboards: [{ name: 'A2', html: page('A2') }] })
    return { directory, tools, run, events }
  }
  const versionOf = (text: string) => /layoutVersion: (\S+)/.exec(text)?.[1] ?? ''

  it('is listed with a host on files, and canvas_describe without an id gives the layout', async () => {
    const { tools, run } = await setup()
    expect(tools.map((tool) => tool.name)).toContain('canvas_arrange')
    expect(tools.find((tool) => tool.name === 'canvas_create')?.input).toMatchObject({
      properties: { below: { type: 'string' } },
    })
    const layout = (await run('canvas_describe', {})).text
    expect(layout).toContain('file: Main (main)')
    expect(layout).toContain('row 1 (unnamed):')
    expect(layout).toContain('  column 3: main:a2 "A2"')
    const list = JSON.parse((await run('canvas_list', {})).text)
    expect(list.files[0].layoutVersion).toBe(versionOf(layout))
  })

  it('puts A2 below A, says where everything is, and tells the editor', async () => {
    const { run, events, directory } = await setup()
    const base = versionOf((await run('canvas_describe', { file: 'main' })).text)
    events.length = 0
    const result = await run('canvas_arrange', {
      baseVersion: base,
      moves: [{ op: 'move', artboards: ['main:a2'], below: 'main:cover-a' }],
    })
    expect(result.isError).toBeUndefined()
    expect(result.text).toContain('Arranged.')
    expect(result.text).toContain('row 2 "Row 2":\n  column 1: main:a2 "A2"')
    expect(events.map((event) => [event.phase, event.action, event.artboard, event.file])).toEqual([
      ['start', 'edit', 'a2', 'main'],
      ['end', 'edit', 'a2', 'main'],
    ])
    expect(events[0]?.label).toBe('Arranging A2')
    expect(events[1]?.ok).toBe(true)
    // What the Studio reads (the file's state) has the row.
    const file = new Project(directory)
    await file.sync()
    expect((await file.file('main')?.state())?.find((entry) => entry.id === 'a2')).toMatchObject({
      row: 'Row 2',
    })
  })

  it('answers a conflict with the current layout and moves nothing', async () => {
    const { run, events } = await setup()
    const base = versionOf((await run('canvas_describe', {})).text)
    await run('canvas_arrange', {
      baseVersion: base,
      moves: [{ op: 'move', artboards: ['a2'], row: 'Mobile' }],
    })
    events.length = 0
    const stale = await run('canvas_arrange', {
      baseVersion: base,
      moves: [{ op: 'moveRow', row: 'Mobile', to: 1 }],
    })
    expect(stale.isError).toBe(true)
    expect(stale.text).toMatch(/^conflict: the layout changed/)
    expect(stale.text).toContain('row 1 (unnamed):')
    expect(events.at(-1)).toMatchObject({ phase: 'end', ok: false })
  })

  it('explains unknown artboards, rows and files', async () => {
    const { run } = await setup()
    const base = versionOf((await run('canvas_describe', {})).text)
    const unknown = await run('canvas_arrange', {
      baseVersion: base,
      moves: [{ op: 'move', artboards: ['nope'], below: 'cover-a' }],
    })
    expect(unknown.isError).toBe(true)
    expect(unknown.text).toContain('No artboard "nope" in this file. The artboards are: cover-a')
    expect(unknown.text).toContain('Nothing moved.')
    const row = await run('canvas_arrange', {
      baseVersion: base,
      moves: [{ op: 'renameRow', row: 4, name: 'X' }],
    })
    expect(row.text).toContain('There is no row 4: the rows are 1 (unnamed).')
    const other = await run('canvas_arrange', {
      baseVersion: base,
      file: 'main',
      moves: [{ op: 'move', artboards: ['landing:x'], row: 1 }],
    })
    expect(other.text).toContain('is not in the file "Main"')
    await expect(run('canvas_arrange', { moves: [] })).rejects.toThrow('Pass `baseVersion`')
  })

  it('places new proposals with canvas_create, and the result says where', async () => {
    const { run } = await setup()
    const result = await run('canvas_create', {
      group: 'Cover v2',
      artboards: [
        { name: 'A', html: page('A v2') },
        { name: 'B', html: page('B v2') },
      ],
      below: 'cover-a',
    })
    expect(result.text).toContain('- main:cover-v2-a: Cover v2 · A (row 2, column 1)')
    expect(result.text).toContain('- main:cover-v2-b: Cover v2 · B (row 2, column 2)')
    await expect(
      run('canvas_create', { artboards: [{ name: 'C', html: page('C') }], below: 'nope' }),
    ).rejects.toThrow('No artboard "nope"')
  })

  it('reads a manifest a person edited by hand as it is', async () => {
    const { run, directory } = await setup()
    const manifest = path.join(new Project(directory).root, 'files', 'main', MANIFEST)
    const body = JSON.parse(await readFile(manifest, 'utf8'))
    body.artboards[2].row = 'Below'
    body.artboards[2].column = 2
    await writeFile(manifest, JSON.stringify(body))
    await new Promise((resolve) => setTimeout(resolve, 600))
    const layout = (await run('canvas_describe', {})).text
    expect(layout).toContain('row 2 "Below":\n  column 2: main:a2 "A2"')
  })
})

describe('proposals for a current design', () => {
  // The agent only sees the canvas through these tools: a wrong id must fail before anything is
  // written, and the proposals must land beside the design they are compared with.
  it('places them after it, with captions the agent can read and change', async () => {
    const project = new Project(await temporary())
    const main = await project.createFile('Orders')
    await main.create([
      { name: 'Now', html: page('Now') },
      { name: 'Later', html: page('Later') },
    ])
    const tools = createCanvasTools({ project: toolProject(project) })
    const run = async (name: string, input: unknown) => {
      const tool = tools.find((entry) => entry.name === name) as CanvasTool
      return (await tool.run(input)).text
    }
    const artboards = [
      { name: 'A', html: page('A'), caption: 'Shorter rows.' },
      { name: 'B', html: page('B') },
    ]
    await expect(
      run('canvas_create', { group: 'List', basedOn: 'orders:gone', artboards }),
    ).rejects.toThrow('no artboard "gone"')
    expect(main.list()).toHaveLength(2)

    // The file comes from the qualified id.
    await run('canvas_create', { group: 'List', basedOn: 'orders:now', artboards })
    expect(main.list().map((artboard) => artboard.id)).toEqual(['now', 'list-a', 'list-b', 'later'])
    const listed = async () =>
      (
        JSON.parse(await run('canvas_list', { file: 'orders' })) as {
          files: { artboards: { caption?: string; basedOn?: string; version: string }[] }[]
        }
      ).files[0]?.artboards[1]
    expect(await listed()).toMatchObject({ caption: 'Shorter rows.', basedOn: 'orders:now' })

    const change = (baseVersion: string, caption: string) =>
      run('canvas_apply', {
        id: 'orders:list-a',
        baseVersion,
        operations: [{ op: 'setText', selector: 'h1', content: caption }],
        caption,
      })
    await change('stale', 'Never')
    expect((await listed())?.caption).toBe('Shorter rows.')
    await change((await listed())?.version ?? '', 'Two columns.')
    expect((await listed())?.caption).toBe('Two columns.')
  })
})

describe('the versions of a screen for several platforms', () => {
  const setup = async () => {
    const directory = await temporary()
    const project = new Project(directory)
    const main = await project.createFile('App')
    const tools = createCanvasTools({ project: toolProject(project) })
    const run = async (name: string, input: unknown) => {
      const tool = tools.find((entry) => entry.name === name) as CanvasTool
      return (await tool.run(input)).text
    }
    const listed = async (id: string) => {
      const list = JSON.parse(await run('canvas_list', { file: 'app' })) as {
        files: {
          artboards: {
            id: string
            version: string
            screenState?: string
            otherVersions?: Record<string, string>
          }[]
        }[]
      }
      return list.files[0]?.artboards.find((entry) => entry.id === `app:${id}`)
    }
    const change = async (id: string, text: string, synced?: boolean) =>
      JSON.parse(
        await run('canvas_apply', {
          id: `app:${id}`,
          baseVersion: (await listed(id))?.version,
          operations: [{ op: 'setText', selector: 'h1', content: text }],
          ...(synced === undefined ? {} : { synced }),
        }),
      ) as { screen?: string }
    const state = async (id: string) => (await listed(id))?.screenState
    return { directory, main, run, listed, state, change }
  }
  const three = ['ios', 'android', 'web'].map((platform) => ({
    name: platform,
    html: page(platform),
    platform,
  }))

  it('says which are behind until each is brought up to date, also after a restart', async () => {
    const { directory, main, run, listed, state, change } = await setup()
    for (const artboards of [three.slice(0, 1), [three[0], three[0]]]) {
      await expect(run('canvas_create', { screen: 'Home', artboards })).rejects.toThrow()
    }
    await run('canvas_create', { file: 'App', screen: 'Home', artboards: three })
    expect(await listed('ios')).toMatchObject({
      screenState: 'up to date',
      otherVersions: { android: 'app:android', web: 'app:web' },
    })

    expect((await change('ios', 'New')).screen).toContain('Android (app:android), Web (app:web)')
    expect(await state('ios')).toBe('changed: Android, Web without it')
    expect(await state('web')).toBe('behind: iOS changed')

    const left = (await change('android', 'New', true)).screen
    expect(left).toContain('Web (app:web)')
    expect(left).not.toContain('Android')
    expect(await state('android')).toBe('up to date')
    const again = new Project(directory)
    await again.sync(0)
    const file = again.file('app')
    await file?.sync(0)
    expect(file?.list()).toEqual(main.list())

    expect((await change('web', 'New', true)).screen).toBeUndefined()
    expect(await state('ios')).toBe('up to date')
    expect(main.get('android')?.matches).toBeUndefined()

    await change('ios', 'x')
    await change('web', 'y')
    expect(await state('ios')).toBe('changed: Android, Web without it; behind: Web changed')
    expect(await main.syncScreen('android')).toBe(true)
    expect(await state('ios')).toBe('up to date')
  })

  it('adds versions to a screen, one per platform', async () => {
    const { main, run, state, change } = await setup()
    await main.create([
      { name: 'Home', html: page('Home') },
      { name: 'Other', html: page('Other') },
    ])
    const add = (platforms: string[], currentPlatform?: string) =>
      run('canvas_create', {
        versionOf: 'app:home',
        ...(currentPlatform ? { currentPlatform } : {}),
        artboards: platforms.map((platform) => ({ name: platform, html: page('b'), platform })),
      })
    await expect(add(['android'])).rejects.toThrow('currentPlatform')
    await add(['android', 'web'], 'ios')
    expect(main.list().map(({ id, platform, screen }) => [id, platform, screen])).toEqual([
      ['home', 'ios', 'Home'],
      ['android', 'android', 'Home'],
      ['web', 'web', 'Home'],
      ['other', undefined, undefined],
    ])
    for (const platform of ['ios', 'web']) {
      await expect(add([platform])).rejects.toThrow('already has its')
    }
    // Made from the design as it is: it has the change the older ones lack.
    await change('home', 'New')
    await add(['linux'])
    expect(await state('linux')).toBe('up to date')
    expect(await state('web')).toBe('behind: iOS changed')
  })

  it('keeps a proposal without touching the other platforms, in the screen when it replaces', async () => {
    const { main, run, state } = await setup()
    await run('canvas_create', { file: 'App', screen: 'Home', artboards: three })
    await run('canvas_create', {
      group: 'Home',
      basedOn: 'app:ios',
      artboards: [
        { name: 'A', html: page('A') },
        { name: 'B', html: page('B') },
      ],
    })
    // Under the screen, for its platform.
    expect(grid(main.list())).toEqual(['-: ios@1 android@1 web@1', 'Row 2: home-a@1 home-b@2'])
    expect(main.get('home-a')?.platform).toBe('ios')
    const before = main.list()

    const plain = await main.keep('home-a')
    if (!plain.ok) throw new Error(plain.error)
    expect(main.list().map((item) => item.id)).toEqual(['ios', 'android', 'web', 'home-a'])
    await main.restore(plain.trash)
    expect(main.list()).toEqual(before)

    const replaced = await main.keep('home-a', { replaceCurrent: true })
    if (!replaced.ok) throw new Error(replaced.error)
    expect(main.list().map(({ id, screen }) => [id, screen])).toEqual([
      ['home-a', 'Home'],
      ['android', 'Home'],
      ['web', 'Home'],
    ])
    expect(await state('android')).toBe('behind: iOS changed')
    expect(await main.restore(replaced.trash)).toEqual(['ios', 'home-b'])
    expect(main.list()).toEqual(before)
    expect((await main.read('home-a'))?.html).toBe(page('A'))
  })
})
