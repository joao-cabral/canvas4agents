/**
 * The agent contract of canvas4agents: read a document with its version, describe it as a short
 * outline with ids, and apply selector-based operations with a version check, so an agent never
 * wipes an edit made by hand. Portable: runs in Node 20+, browsers and Workers (no Node APIs).
 */

export { sanitizeCorners } from '../protocol.js'
export {
  ACTIVITY_DRAFTS,
  ACTIVITY_EVENTS,
  type ActivityMessage,
  type ActivityState,
  type AgentAction,
  type AgentEvent,
  type AgentEventInput,
  type AgentStatus,
  type AgentTarget,
  callLabel,
  createLabel,
  type Draft,
  type DraftEndReason,
  type DraftState,
  EMPTY_ACTIVITY,
  editLabel,
  parseActivityMessage,
  reduceActivity,
  thingOf,
} from './activity.js'
export { ActivityHub, BUSY_STALE_MS, EVENT_LIMIT, REPLAY_MS, sse } from './activity-hub.js'
export {
  ARRANGE_OPS,
  ArrangeError,
  type ArrangeMove,
  type ArrangePlace,
  arrange,
  COLUMN_LIMIT,
  cleanRow,
  type LayoutItem,
  type LayoutRow,
  layoutRows,
  layoutVersion,
  ROW_NAME_LIMIT,
  type RowRef,
  restoreMoves,
  validColumn,
} from './arrange.js'
export { CAPTION_LIMIT, cleanCaption } from './caption.js'
export {
  type CollectionInfo,
  type CollectionStore,
  collectionSlug,
  createMemoryCollections,
  findCollection,
  type MemoryCollections,
  qualifyId,
  splitId,
} from './collections.js'
export {
  addedHtml,
  artboardStyles,
  COMPONENT_NAME,
  type ComponentVariant,
  componentName,
  DEFAULT_COMPONENTS_COLLECTION,
  DEFAULT_VARIANT,
  extractComponents,
  type ProjectComponent,
  readComponents,
  reuseWarnings,
} from './components.js'
export {
  type ContextItem,
  type ContextNote,
  type ContextTools,
  contextNote,
  DEFAULT_CONTEXT_TOOLS,
} from './context.js'
export {
  type DescribedNode,
  type DescribeOptions,
  type DocumentDescription,
  describe,
} from './describe.js'
export {
  BRIEF_FILES,
  BRIEF_SUMMARY_LIMIT,
  type BriefSummary,
  briefLine,
  type DesignContext,
  summarizeBrief,
} from './design-brief.js'
export { locateFindings } from './design-findings.js'
export { type BuiltInFinding, checkHtml, cornerFindings } from './design-rules.js'
export {
  type ApplyOptions,
  type ApplyResult,
  apply,
  type ReadResult,
  read,
} from './document.js'
export {
  CREATE_TOOL,
  DRAFT_HTML_LIMIT,
  DRAFT_IDLE_MS,
  DRAFT_INPUT_LIMIT,
  DRAFT_LIMIT,
  DRAFT_PUSH_MS,
  type DraftStart,
  DraftTracker,
  type FileResolver,
} from './draft-tracker.js'
export { ELEMENT_HTML_LIMIT, elementAt } from './element.js'
export {
  type DesignFinding,
  DesignFindings,
  type DesignSeverity,
  FINDING_RULES_LISTED,
  FINDINGS_PER_ARTBOARD,
  findingGroupLines,
  findingLines,
  plainMessage,
} from './findings.js'
export {
  connectLiveSession,
  DEFAULT_LIVE_PORT,
  fromBase64,
  LIVE_CLOSE_PROJECT,
  LIVE_CLOSE_PROTOCOL,
  LIVE_PROTOCOL,
  LIVE_PROTOCOLS,
  type LiveCapabilities,
  type LiveCapture,
  type LiveCaptureMotion,
  type LiveClientMessage,
  type LiveComment,
  type LiveCorner,
  type LiveCornersRequest,
  type LiveDocument,
  type LiveExport,
  type LiveExportFormat,
  type LiveExportOptions,
  type LiveRect,
  type LiveServerActivity,
  type LiveServerError,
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
  type DraftArtboard,
  type DraftInput,
  draftInput,
  PartialJsonReader,
  type PartialNode,
} from './partial-json.js'
export { replySavedComment, toLiveComments } from './saved-comments.js'
export {
  isPhone,
  isPlatform,
  PLATFORM_NAMES,
  PLATFORMS,
  type Platform,
  type Screen,
  type ScreenItem,
  type ScreenStatus,
  type ScreenSync,
  type ScreenVersion,
  screenOf,
  screenStatus,
  screensOf,
  syncScreen,
  takeScreenPlace,
  withSync,
} from './screens.js'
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
export {
  type CanvasTool,
  type CanvasToolsDeps,
  type CanvasToolsOptions,
  type CheckedArtboard,
  createCanvasTools,
  type ExportInput,
  parseCaptureInput,
  parseCreateInput,
  parseExportInput,
  type ToolActivity,
  type ToolCall,
  type ToolResult,
} from './tools/create-tools.js'
export {
  type CanvasToolName,
  type JsonSchema,
  TOOL_INPUTS,
  type ToolTextOptions,
  toolDescriptions,
} from './tools/descriptions.js'
export {
  type LiveEditors,
  liveProject,
  storeProject,
  type ToolArrangeResult,
  type ToolArtboard,
  type ToolArtboardInput,
  type ToolFile,
  type ToolProject,
} from './tools/project.js'
export { validateInput } from './tools/validate.js'
export { contentVersion } from './version.js'
