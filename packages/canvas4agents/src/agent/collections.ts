import { createMemoryStore, type DocumentStore, type MemoryStore } from './store.js'

/**
 * Collections group documents: the canvas files of a project ("Main", "Landing", "Components"),
 * the pages of a site, the boards of a workspace. Each one is a {@link DocumentStore} of its own;
 * tools that see several collections name a document by a qualified id, `<collection>:<id>`.
 */
export type CollectionInfo = {
  /** Unique, `[a-z0-9-]`: what qualified ids carry. */
  slug: string
  /** Display name. */
  name: string
  /** Number of documents. */
  count: number
  /** ISO date, when the store knows it. */
  createdAt?: string
}

export interface CollectionStore {
  collections(): Promise<CollectionInfo[]>
  /** The collection by slug or name (case-insensitive), or `undefined`. */
  collection(ref: string): Promise<DocumentStore | undefined>
  /** A new collection; `from` copies another one's documents. */
  create?(name: string, options?: { from?: string }): Promise<CollectionInfo>
}

/** `qualifyId('landing', 'home')` → `"landing:home"`; without a collection, the id as is. */
export function qualifyId(collection: string | undefined, id: string): string {
  return collection ? `${collection}:${id}` : id
}

/** `"landing:home"` → collection `landing`, id `home`; a plain id has no collection. */
export function splitId(ref: string): { collection?: string; id: string } {
  const at = ref.indexOf(':')
  return at > 0 ? { collection: ref.slice(0, at), id: ref.slice(at + 1) } : { id: ref }
}

/** A slug for a collection name: `"Landing page"` → `"landing-page"`. */
export function collectionSlug(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'collection'
  )
}

/** The collection a person or an agent means: by slug, then by name (case-insensitive). */
export function findCollection<T extends Pick<CollectionInfo, 'slug' | 'name'>>(
  collections: readonly T[],
  ref: string,
): T | undefined {
  const wanted = ref.trim().toLowerCase()
  return (
    collections.find((entry) => entry.slug === wanted) ??
    collections.find((entry) => entry.name.toLowerCase() === wanted) ??
    collections.find((entry) => entry.slug === collectionSlug(ref))
  )
}

export type MemoryCollections = CollectionStore & {
  create(name: string, options?: { from?: string }): Promise<CollectionInfo>
  /** The collection's store by slug or name, to write without a version check. */
  memory(ref: string): MemoryStore | undefined
}

/** A {@link CollectionStore} in memory, for tests, demos and as a model for other adapters. */
export function createMemoryCollections(
  initial: Readonly<Record<string, readonly { id: string; html: string; name?: string }[]>> = {},
): MemoryCollections {
  const entries: { info: Omit<CollectionInfo, 'count'>; store: MemoryStore }[] = []
  const find = (ref: string) =>
    findCollection(
      entries.map((entry) => ({ ...entry, slug: entry.info.slug, name: entry.info.name })),
      ref,
    )
  const count = async (store: MemoryStore) => (await store.list()).length
  const add = (name: string, documents: readonly { id: string; html: string; name?: string }[]) => {
    const base = collectionSlug(name)
    let slug = base
    for (let index = 2; entries.some((entry) => entry.info.slug === slug); index++) {
      slug = `${base}-${index}`
    }
    const entry = {
      info: { slug, name, createdAt: new Date().toISOString() },
      store: createMemoryStore(documents),
    }
    entries.push(entry)
    return entry
  }
  for (const [name, documents] of Object.entries(initial)) add(name, documents)
  return {
    collections: async () =>
      Promise.all(
        entries.map(async (entry) => ({ ...entry.info, count: await count(entry.store) })),
      ),
    collection: async (ref) => find(ref)?.store,
    memory: (ref) => find(ref)?.store,
    create: async (name, options = {}) => {
      let documents: { id: string; html: string; name?: string }[] = []
      if (options.from) {
        const source = find(options.from)
        if (!source) throw new Error(`No collection "${options.from}".`)
        documents = await Promise.all(
          (await source.store.list()).map(async (info) => {
            const document = await source.store.get(info.id)
            return {
              id: info.id,
              html: document?.html ?? '',
              ...(info.name ? { name: info.name } : {}),
            }
          }),
        )
      }
      const entry = add(name, documents)
      return { ...entry.info, count: documents.length }
    },
  }
}
