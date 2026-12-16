// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { apply, read } from './document.js'
import { createMemoryStore } from './store.js'
import { contentVersion } from './version.js'

const page = (title: string, cta: string) =>
  `<!doctype html><html><head><style>h1{color:red}</style></head><body><section id="hero"><h1>${title}</h1><a id="cta" href="#">${cta}</a></section></body></html>`

async function setup() {
  const store = createMemoryStore([{ id: 'a', name: 'A', html: page('Agent title', 'Buy') }])
  const first = await read(store, 'a')
  if (!first.ok) throw new Error(first.message)
  // A person edits the title by hand after the agent read version `first.version`.
  store.set('a', page('Hand title', 'Buy'))
  return { store, firstVersion: first.version }
}

describe('apply after a hand edit', () => {
  it('a patch on the current version changes only its elements and keeps the hand edit', async () => {
    const { store } = await setup()
    const before = await read(store, 'a')
    expect(before).toMatchObject({ ok: true, editedBy: 'human' })
    if (!before.ok) return

    const result = await apply(
      store,
      'a',
      [
        { op: 'setText', selector: '#cta', content: 'Buy now' },
        // `nodeId` from describe: <section> is child 0 of <body>, <h1> its child 0.
        { op: 'setAttributes', nodeId: '0.0', attributes: { class: 'big' } },
      ],
      { baseVersion: before.version },
    )

    expect(result).toMatchObject({ status: 'ok', changed: true })
    const after = await read(store, 'a')
    if (!after.ok) return
    expect(result).toMatchObject({ version: after.version })
    expect(after.editedBy).toBe('agent')
    expect(after.html).toContain('<h1 class="big">Hand title</h1>')
    expect(after.html).toContain('Buy now')
    expect(after.html).not.toContain('Agent title')
  })

  it('refuses a write based on the version before the hand edit', async () => {
    const { store, firstVersion } = await setup()

    const result = await apply(store, 'a', [{ op: 'setText', selector: '#cta', content: 'Now' }], {
      baseVersion: firstVersion,
    })

    const current = contentVersion(page('Hand title', 'Buy'))
    expect(result).toMatchObject({
      status: 'conflict',
      currentVersion: current,
      editedBy: 'human',
    })
    expect(result.status === 'conflict' && result.message).toContain('Read it again')
    const kept = await read(store, 'a')
    expect(kept.ok && kept.html).toContain('Hand title')

    const retried = await apply(store, 'a', [{ op: 'setText', selector: '#cta', content: 'Now' }], {
      baseVersion: current,
    })
    expect(retried).toMatchObject({ status: 'ok', changed: true })
  })

  it('saves nothing when one operation fails', async () => {
    const { store } = await setup()
    const before = await read(store, 'a')
    if (!before.ok) return
    const result = await apply(
      store,
      'a',
      [
        { op: 'setText', selector: 'h1', content: 'Changed' },
        { op: 'setText', selector: 'h2', content: 'Nope' },
      ],
      { baseVersion: before.version },
    )
    expect(result).toMatchObject({ status: 'error', code: 'no_match', op: 1, found: 0 })
    const after = await read(store, 'a')
    expect(after).toEqual(before)
  })

  it('reports a conflict when the store refuses the compare-and-set (a race)', async () => {
    const { store } = await setup()
    const before = await read(store, 'a')
    if (!before.ok) return
    const racing = {
      ...store,
      put: async (...args: Parameters<typeof store.put>) => {
        store.set('a', page('Typed meanwhile', 'Buy'))
        return store.put(...args)
      },
    }
    const result = await apply(racing, 'a', [{ op: 'remove', selector: '#cta' }], {
      baseVersion: before.version,
    })
    expect(result).toMatchObject({ status: 'conflict', editedBy: 'human' })
    const after = await read(store, 'a')
    expect(after.ok && after.html).toContain('Typed meanwhile')
  })

  it('answers not_found and a no-op without writing', async () => {
    const { store } = await setup()
    expect(await read(store, 'zzz')).toMatchObject({ ok: false, error: 'not_found' })
    expect(await apply(store, 'zzz', [], { baseVersion: 'x' })).toMatchObject({
      status: 'not_found',
    })
    const before = await read(store, 'a')
    if (!before.ok) return
    const same = await apply(store, 'a', [{ op: 'setText', selector: '#cta', content: 'Buy' }], {
      baseVersion: before.version,
    })
    expect(same).toMatchObject({ status: 'ok', changed: false, version: before.version })
    expect((await read(store, 'a')).ok && (await store.get('a'))?.editedBy).toBe('human')
  })
})
