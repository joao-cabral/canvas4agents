/**
 * The canvas4agents Studio: an app to see and edit a project's canvas files with an agent. Mount
 * it on a {@link StudioApi}: `httpStudioApi()` for the Studio server, `memoryStudioApi()` for a
 * page without one. Import `canvas4agents/react/styles.css` and `@canvas4agents/studio/styles.css`.
 */
export {
  BLANK_ARTBOARD,
  BLANK_ARTBOARD_HEIGHT,
  STUDIO_DOCUMENT_LIMIT,
  STUDIO_EXPORT_LIMIT,
  STUDIO_MESSAGE_LIMIT,
  type StudioApi,
  type StudioArtboard,
  type StudioComponent,
  type StudioDownloadResult,
  type StudioExport,
  type StudioExportItem,
  type StudioFile,
  type StudioHostAdapter,
  type StudioInMessage,
  type StudioKeepResult,
  type StudioOutMessage,
  type StudioProject,
  type StudioSaveResult,
  type StudioState,
} from './api.js'
export {
  DESIGN_COMMANDS,
  DesignFindingsButton,
  DesignMenu,
  type StudioDesignCommand,
} from './ui/design.js'
export { type HttpStudioOptions, httpStudioApi } from './ui/http-api.js'
export {
  type MemoryArtboardInput,
  type MemoryStudioOptions,
  memoryStudioApi,
} from './ui/memory-api.js'
export { type MountStudioOptions, mountStudio } from './ui/mount.js'
export { StudioApp, type StudioAppProps, type StudioView } from './ui/studio-app.js'
export { type StudioArtboards, useStudioArtboards } from './ui/use-studio-artboards.js'
