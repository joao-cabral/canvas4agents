import {
  type AppliedOperation,
  type ApplyOperationsOptions,
  applyOperations,
  type Operation,
  type OperationError,
} from './operations.js'
import type { DocumentStore, EditedBy } from './store.js'

export type ReadResult =
  | { ok: true; id: string; html: string; version: string; editedBy: EditedBy; name?: string }
  | { ok: false; error: 'not_found'; message: string }

/** The document as stored now, with the version to send as `baseVersion`. */
export async function read(store: DocumentStore, id: string): Promise<ReadResult> {
  const document = await store.get(id)
  if (!document) return notFound(id)
  return { ok: true, ...document }
}

export type ApplyOptions = ApplyOperationsOptions & {
  /** Version of the document the operations were written against (from `read`). */
  baseVersion: string
  /** Who is writing. Default `'agent'`. */
  editedBy?: EditedBy
}

export type ApplyResult =
  | { status: 'ok'; version: string; changed: boolean; applied: AppliedOperation[] }
  | { status: 'conflict'; currentVersion: string; editedBy: EditedBy; message: string }
  | { status: 'not_found'; message: string }
  | ({ status: 'error' } & Omit<OperationError, 'ok'>)

/**
 * Applies the operations to the document's current HTML and stores the result, all or nothing:
 * when the document is not at `baseVersion` (someone edited it after the read) nothing is written
 * and the answer says who changed it; when any operation fails nothing is written either.
 */
export async function apply(
  store: DocumentStore,
  id: string,
  operations: readonly Operation[],
  options: ApplyOptions,
): Promise<ApplyResult> {
  const { baseVersion, editedBy = 'agent', ...patchOptions } = options
  const current = await store.get(id)
  if (!current) return { status: 'not_found', message: notFound(id).message }
  if (current.version !== baseVersion) return conflict(id, baseVersion, current)
  if (!operations.length) {
    return {
      status: 'error',
      code: 'invalid',
      message: 'Send at least one operation.',
    }
  }
  const result = applyOperations(current.html, operations, patchOptions)
  if (!result.ok) {
    const { ok: _ok, ...error } = result
    return { status: 'error', ...error }
  }
  if (result.html === current.html) {
    return { status: 'ok', version: current.version, changed: false, applied: result.applied }
  }
  const put = await store.put(id, result.html, { baseVersion, editedBy })
  if (!put.ok) {
    if (!put.current) return { status: 'not_found', message: notFound(id).message }
    return conflict(id, baseVersion, put.current)
  }
  return { status: 'ok', version: put.version, changed: true, applied: result.applied }
}

function conflict(
  id: string,
  baseVersion: string,
  current: { version: string; editedBy: EditedBy },
): ApplyResult {
  const who =
    current.editedBy === 'human' ? 'A person edited it by hand' : 'Another agent write changed it'
  return {
    status: 'conflict',
    currentVersion: current.version,
    editedBy: current.editedBy,
    message: `Nothing was saved: "${id}" is no longer at version ${baseVersion}. ${who}; it is now at version ${current.version}. Read it again and apply only your change to the current HTML, with the new version as baseVersion. Never resend older HTML: it would erase those edits.`,
  }
}

function notFound(id: string) {
  return {
    ok: false as const,
    error: 'not_found' as const,
    message: `No document "${id}". List the documents to see their ids.`,
  }
}
