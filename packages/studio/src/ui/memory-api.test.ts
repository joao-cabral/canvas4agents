import { contentVersion } from 'canvas4agents/agent'
import { describe, expect, test } from 'vitest'
import { memoryStudioApi } from './memory-api.js'

// The in-memory backend stands in for the Studio server on pages without one and in tests, so it
// must keep the same promises: a save never overwrites a change the page has not seen, a keep can
// be undone, and files behave as the server's do.

const seed = () =>
  memoryStudioApi({
    projects: [
      {
        key: 'demo',
        name: 'Demo',
        files: [
          { name: 'Main', artboards: [{ id: 'home', name: 'Home', html: '<h1>Home</h1>' }] },
          {
            name: 'Proposals',
            artboards: [
              { id: 'a', name: 'Proposal A', html: '<h1>A</h1>', group: 'Hero' },
              { id: 'b', name: 'Proposal B', html: '<h1>B</h1>', group: 'Hero' },
            ],
          },
        ],
      },
    ],
  })

describe('memoryStudioApi', () => {
  test('saves at the version read or a seen one, and answers a conflict otherwise', async () => {
    const api = seed()
    const { projects } = await api.state()
    const file = projects[0]?.file.key ?? ''
    const first = await api.readArtboard(file, 'home')
    expect(first?.version).toBe(contentVersion('<h1>Home</h1>'))

    const saved = await api.saveArtboard(file, 'home', '<h1>Mine</h1>', first?.version ?? '', [])
    expect(saved).toEqual({ status: 'ok', version: contentVersion('<h1>Mine</h1>') })

    // Written elsewhere meanwhile: a save from the first version must not overwrite it.
    await api.saveArtboard(file, 'home', '<h1>Agent</h1>', contentVersion('<h1>Mine</h1>'), [])
    const stale = await api.saveArtboard(file, 'home', '<h1>Late</h1>', first?.version ?? '', [])
    expect(stale).toEqual({
      status: 'conflict',
      version: contentVersion('<h1>Agent</h1>'),
      html: '<h1>Agent</h1>',
    })

    // A version this page had (it was the one that wrote it) is fine.
    const seen = await api.saveArtboard(file, 'home', '<h1>Late</h1>', first?.version ?? '', [
      contentVersion('<h1>Agent</h1>'),
    ])
    expect(seen.status).toBe('ok')
    expect(await api.saveArtboard(file, 'gone', 'x', '', [])).toEqual({ status: 'gone' })
  })

  test('replaces the current design only when asked, and restores it', async () => {
    const api = seed()
    const made = (await api.state('demo', 'main')).projects[0]
    const file = made?.file.key ?? ''
    const basedOn = 'home'
    const only = memoryStudioApi({
      projects: [
        {
          name: 'P',
          files: [
            {
              name: 'Main',
              artboards: [
                { id: basedOn, name: 'Home', html: 'home' },
                { id: 'a', name: 'A', html: 'a', group: 'Hero', basedOn, caption: 'Shorter.' },
                { id: 'b', name: 'B', html: 'b', group: 'Hero', basedOn },
              ],
            },
          ],
        },
      ],
    })
    const key = (await only.state()).projects[0]?.file.key ?? ''
    const list = async () => (await only.state()).projects[0]?.artboards ?? []
    const before = await list()
    expect(before[1]?.caption).toBe('Shorter.')
    const kept = await only.keepProposal(key, 'b')
    expect((await list()).map((artboard) => artboard.id)).toEqual(['home', 'b'])
    await only.restoreProposals(key, kept.trash)
    expect(await list()).toEqual(before)
    const replaced = await only.keepProposal(key, 'b', { replaceCurrent: true })
    expect(replaced.replaced).toEqual({ id: 'home', name: 'Home' })
    expect((await list()).map((artboard) => artboard.id)).toEqual(['b'])
    await only.restoreProposals(key, replaced.trash)
    expect(await list()).toEqual(before)

    expect((await api.captionArtboard?.(file, 'home', ' New '))?.caption).toBe('New')
    expect(await api.captionArtboard?.(file, 'home', '')).not.toHaveProperty('caption')
  })

  test('the versions of a screen agree again when a person says so', async () => {
    const api = memoryStudioApi({
      projects: [
        {
          name: 'P',
          files: [
            {
              name: 'Main',
              artboards: [
                { id: 'i', name: 'I', html: 'i', platform: 'ios', screen: 'Home' },
                { id: 'a', name: 'A', html: 'a', platform: 'android', screen: 'Home' },
              ],
            },
          ],
        },
      ],
    })
    const key = (await api.state()).projects[0]?.file.key ?? ''
    const synced = async () =>
      ((await api.state()).projects[0]?.artboards ?? []).map((item) => item.synced === item.version)
    expect(await synced()).toEqual([true, true])
    await api.saveArtboard(key, 'i', 'new', contentVersion('i'), [])
    expect(await synced()).toEqual([false, true])
    await api.syncScreen?.(key, 'a')
    expect(await synced()).toEqual([true, true])
  })

  test('keeps one proposal and restores the others in place', async () => {
    const api = seed()
    const proposals = (await api.state('demo', 'proposals')).projects[0]
    expect(proposals?.file.slug).toBe('proposals')
    const file = proposals?.file.key ?? ''

    const kept = await api.keepProposal(file, 'b')
    expect(kept.kept).toEqual({ id: 'b', name: 'Proposal B', group: 'Hero' })
    expect(kept.removed).toEqual([{ id: 'a', name: 'Proposal A' }])
    const after = await api.state('demo', 'proposals')
    expect(after.projects[0]?.artboards.map((artboard) => artboard.id)).toEqual(['b'])

    expect(await api.restoreProposals(file, kept.trash)).toEqual({ restored: ['a'] })
    const back = await api.state('demo', 'proposals')
    expect(back.projects[0]?.artboards.map((artboard) => artboard.id)).toEqual(['a', 'b'])
    await expect(api.restoreProposals(file, kept.trash)).rejects.toThrow()
    await expect(api.keepProposal(file, 'missing')).rejects.toThrow()
  })

  test('makes, renames, opens and deletes files', async () => {
    const api = seed()
    const made = await api.createFile('demo', { name: 'Ideas' })
    expect(made).toMatchObject({ slug: 'ideas', name: 'Ideas' })
    const copy = await api.createFile('demo', { from: 'main' })
    expect(copy.name).toBe('Main copy')
    await expect(api.createFile('demo', { name: 'ideas' })).rejects.toThrow()

    const renamed = await api.renameFile('demo', 'ideas', 'Sketches')
    expect(renamed).toEqual({ ...made, name: 'Sketches' })
    await expect(api.renameFile('demo', 'ideas', 'Main')).rejects.toThrow(/Another file/)

    await api.openFile('demo', 'ideas')
    const state = await api.state('demo')
    expect(state.projects[0]?.file.slug).toBe('ideas')
    // The copy comes right after its source, with its artboards.
    expect(state.projects[0]?.files.map((file) => [file.slug, file.count])).toEqual([
      ['main', 1],
      ['main-copy', 1],
      ['proposals', 2],
      ['ideas', 0],
    ])

    await api.deleteFile('demo', 'ideas')
    const left = await api.state('demo')
    expect(left.projects[0]?.files.map((file) => file.slug)).toEqual([
      'main',
      'main-copy',
      'proposals',
    ])
    expect(left.projects[0]?.file.slug).toBe('main')
  })

  test('lists the components marked on the Components file', async () => {
    const api = memoryStudioApi({
      projects: [
        {
          key: 'p',
          name: 'P',
          files: [
            {
              name: 'Components',
              artboards: [
                {
                  id: 'buttons',
                  name: 'Buttons',
                  html: '<head><style>.btn{color:red}</style></head><body><button data-component="Button" class="btn">Go</button></body>',
                },
              ],
            },
          ],
        },
      ],
    })
    const answer = await api.components('p')
    expect(answer.file?.name).toBe('Components')
    expect(answer.components).toEqual([
      {
        name: 'Button',
        variants: [
          {
            variant: 'default',
            artboard: 'buttons',
            html: '<button data-component="Button" class="btn">Go</button>',
          },
        ],
      },
    ])
    expect(answer.styles).toEqual({ buttons: '<style>.btn{color:red}</style>' })
  })
})
