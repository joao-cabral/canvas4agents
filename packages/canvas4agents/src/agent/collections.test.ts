import { describe, expect, it } from 'vitest'
import {
  collectionSlug,
  createMemoryCollections,
  findCollection,
  qualifyId,
  splitId,
} from './collections.js'
import { apply, read } from './document.js'

// Tools name a document of a collection as `<collection>:<id>`, and people name collections the
// way they see them ("Landing page"): both must lead back to the same documents.

describe('collection ids', () => {
  it('qualifies and splits ids', () => {
    expect(qualifyId('landing', 'home')).toBe('landing:home')
    expect(qualifyId(undefined, 'home')).toBe('home')
    expect(splitId('landing:home')).toEqual({ collection: 'landing', id: 'home' })
    expect(splitId('home')).toEqual({ id: 'home' })
    expect(splitId(':home')).toEqual({ id: ':home' })
  })

  it('finds a collection by slug or by the name people use', () => {
    expect(collectionSlug('Página inicial!')).toBe('pagina-inicial')
    expect(collectionSlug('***')).toBe('collection')
    const list = [
      { slug: 'main', name: 'Main' },
      { slug: 'landing-page', name: 'Landing page' },
    ]
    expect(findCollection(list, 'landing-page')?.name).toBe('Landing page')
    expect(findCollection(list, 'LANDING PAGE')?.slug).toBe('landing-page')
    expect(findCollection(list, 'Landing Page ')?.slug).toBe('landing-page')
    expect(findCollection(list, 'pricing')).toBeUndefined()
  })
})

describe('createMemoryCollections', () => {
  it('keeps documents apart per collection and copies one into a new one', async () => {
    const store = createMemoryCollections({
      Main: [{ id: 'home', html: '<h1 id="t">Main</h1>' }],
      Landing: [{ id: 'home', html: '<h1 id="t">Landing</h1>' }],
    })
    expect((await store.collections()).map(({ slug, name, count }) => [slug, name, count])).toEqual(
      [
        ['main', 'Main', 1],
        ['landing', 'Landing', 1],
      ],
    )
    const landing = await store.collection('landing')
    if (!landing) throw new Error('no landing')
    const current = await read(landing, 'home')
    if (!current.ok) throw new Error(current.message)
    await apply(landing, 'home', [{ op: 'setText', selector: '#t', content: 'New' }], {
      baseVersion: current.version,
    })
    expect((await (await store.collection('Main'))?.get('home'))?.html).toContain('Main')

    const copy = await store.create('Landing', { from: 'landing' })
    expect(copy).toMatchObject({ slug: 'landing-2', name: 'Landing', count: 1 })
    expect((await store.memory('landing-2')?.get('home'))?.html).toContain('New')
    await expect(store.create('X', { from: 'nope' })).rejects.toThrow('No collection "nope"')
  })
})
