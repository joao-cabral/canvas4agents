/**
 * The agent contract of canvas4agents: read a document with its version, describe it as a short
 * outline with ids, and apply selector-based operations with a version check, so an agent never
 * wipes an edit made by hand. Portable: runs in Node 20+, browsers and Workers (no Node APIs).
 */
export {
  type DescribedNode,
  type DescribeOptions,
  type DocumentDescription,
  describe,
} from './describe.js'
export {
  type ApplyOptions,
  type ApplyResult,
  apply,
  type ReadResult,
  read,
} from './document.js'
export {
  connectLiveSession,
  DEFAULT_LIVE_PORT,
  LIVE_PROTOCOL,
  type LiveCapture,
  type LiveClientMessage,
  type LiveComment,
  type LiveDocument,
  type LiveRect,
  type LiveServerMessage,
  type LiveSession,
  type LiveSessionOptions,
  type LiveSource,
  type LiveStatus,
  type LiveWriteResult,
  toBase64,
  type WebSocketLike,
} from './live.js'
export {
  type AppliedOperation,
  type ApplyOperationsOptions,
  applyOperations,
  DEFAULT_MAX_DOCUMENT_BYTES,
  OPERATION_TYPES,
  type Operation,
  type OperationError,
  type OperationErrorCode,
  type OperationsResult,
  type OperationType,
} from './operations.js'
export {
  createMemoryStore,
  type DocumentInfo,
  type DocumentStore,
  documentInfo,
  type EditedBy,
  type MemoryStore,
  type PutResult,
  type StoredDocument,
} from './store.js'
export { contentVersion } from './version.js'
