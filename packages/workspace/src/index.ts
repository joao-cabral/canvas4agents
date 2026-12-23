/**
 * A project's canvas of canvas4agents on disk (Node): canvas files with their artboards,
 * manifest and comments, the migration of an old single canvas, a trash for undoable removals
 * ("Keep this") and an index for pickers. A {@link Project} is a `CollectionStore` and each file a
 * `DocumentStore`, so the agent contract of `canvas4agents/agent` works on them directly.
 */

export { ACTIVITY_PING_MS, serveActivity } from './activity-stream.js'
export {
  type Artboard,
  type ArtboardInput,
  type ArtboardState,
  atomicWrite,
  CanvasFile,
  COMMENTS,
  canvasKey,
  fileKey,
  isArtboardId,
  type KeepResult,
  label,
  legacyGroupName,
  MANIFEST,
  parseManifest,
  slug,
  validWidth,
} from './canvas-file.js'
export { canvasHome } from './canvas-home.js'
export { findDesignContext } from './design-context.js'
export {
  type ExportEntry,
  expandHome,
  exportFileOf,
  exportFolderLeavesProject,
  listExports,
  OutsideProjectError,
  saveExport,
  uniqueExportPath,
  type WriteFileAtOptions,
  type WriteProjectFileOptions,
  writeFileAt,
  writeProjectFile,
} from './export-file.js'
export {
  exportDialogFolder,
  listSavedExports,
  rememberSavedExport,
  SAVED_EXPORTS_LIMIT,
  SETTINGS_FILE,
  savedExportFileOf,
} from './export-settings.js'
export { LockedError, withLock } from './lock.js'
export {
  CanvasMoveError,
  type CanvasPlaceInfo,
  type CanvasPlaceKind,
  type CanvasPlaceOptions,
  PROJECT_RECORD,
  PROJECTS_FOLDER,
} from './place.js'
export {
  COMPONENTS_FILE,
  DEFAULT_FOLDER,
  EXPORTS_FOLDER,
  FILES_FOLDER,
  FILES_INDEX,
  type FileEntry,
  isFileSlug,
  MAIN_FILE,
  openProject,
  Project,
  parseFilesIndex,
  STAGING,
  TRASH_FOLDER,
  titleOf,
  Workspace,
} from './project.js'
export {
  INDEX_ARTBOARDS,
  INDEX_COMPONENTS,
  indexChanges,
  type ProjectIndex,
  type ProjectIndexOptions,
  projectIndex,
} from './project-index.js'
export { type ToolProjectOptions, toolProject } from './tool-project.js'
export { TRASH_LIMIT, Trash, type TrashEntry, type TrashItem } from './trash.js'
