import { contentVersion } from './version.js'

/** Who wrote a document last: a person (by hand, in an editor or on disk) or an agent. */
export type EditedBy = 'human' | 'agent'

export type StoredDocument = {
  id: string
  html: string
  /** Opaque version token: send it back as `baseVersion` to write. */
  version: string
  editedBy: EditedBy
  /** Display name (an artboard's name, a file name). */
  name?: string
}

export type DocumentInfo = Omit<StoredDocument, 'html'> & { bytes: number }

export type PutResult =
  | { ok: true; version: string }
  /** The document is not at `baseVersion` anymore (or is gone): nothing was written. */
  | { ok: false; current?: StoredDocument }

/**
 * Where documents live: memory, a folder, a database, an open editor. `put` is a compare-and-set:
 * it writes only when the document is still at `baseVersion`, so a write based on an old read
 * can never wipe a newer edit.
 */
export interface DocumentStore {
  list(): Promise<DocumentInfo[]>
  get(id: string): Promise<StoredDocument | undefined>
  put(
    id: string,
    html: string,
    options: { baseVersion: string; editedBy: EditedBy },
  ): Promise<PutResult>
}

export function documentInfo(document: StoredDocument): DocumentInfo {
  const { html, ...info } = document
  return { ...info, bytes: html.length }
}

export type MemoryStore = DocumentStore & {
  /** Writes without a version check (a person's edit, a new document). */
  set(id: string, html: string, options?: { editedBy?: EditedBy; name?: string }): StoredDocument
  delete(id: string): void
}

/** A {@link DocumentStore} in memory, for tests, demos and as a model for other adapters. */
export function createMemoryStore(
  initial: readonly { id: string; html: string; name?: string }[] = [],
): MemoryStore {
  const documents = new Map<string, StoredDocument>()
  const set: MemoryStore['set'] = (id, html, options = {}) => {
    const name = options.name ?? documents.get(id)?.name
    const document: StoredDocument = {
      id,
      html,
      version: contentVersion(html),
      editedBy: options.editedBy ?? 'human',
      ...(name ? { name } : {}),
    }
    documents.set(id, document)
    return document
  }
  for (const document of initial) {
    set(document.id, document.html, document.name ? { name: document.name } : {})
  }
  return {
    set,
    delete: (id) => {
      documents.delete(id)
    },
    list: async () => [...documents.values()].map(documentInfo),
    get: async (id) => {
      const document = documents.get(id)
      return document ? { ...document } : undefined
    },
    put: async (id, html, { baseVersion, editedBy }) => {
      const current = documents.get(id)
      if (!current || current.version !== baseVersion) {
        return { ok: false, ...(current ? { current: { ...current } } : {}) }
      }
      return { ok: true, version: set(id, html, { editedBy }).version }
    },
  }
}
