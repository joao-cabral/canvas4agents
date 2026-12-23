/**
 * The canvas4agents Studio: an app to see and edit a project's canvas files with an agent. Mount
 * it on a {@link StudioApi}: `httpStudioApi()` for the Studio server, `memoryStudioApi()` for a
 * page without one, `mcpStudioApi(app)` in an MCP App (its host: `mcpHostAdapter(app)`). Import `canvas4agents/react/styles.css` and `@canvas4agents/studio/styles.css`.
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
  type StudioPlace,
  type StudioPostResult,
  type StudioProject,
  type StudioSaveAsResult,
  type StudioSaveResult,
  type StudioShare,
  type StudioSignIn,
  type StudioState,
  type StudioStateOptions,
  type StudioUpdate,
} from './api.js'
export {
  DESIGN_COMMANDS,
  DesignFindingsButton,
  DesignMenu,
  type StudioDesignCommand,
} from './ui/design.js'
export { type HttpStudioOptions, httpStudioApi } from './ui/http-api.js'
export {
  McpStudioError,
  type McpStudioOptions,
  type McpToolCaller,
  mcpStudioApi,
} from './ui/mcp-api.js'
export {
  designText,
  type McpHostAdapter,
  type McpHostApp,
  type McpHostFeatures,
  type McpHostOptions,
  mcpHostAdapter,
} from './ui/mcp-host.js'
export {
  type MemoryArtboardInput,
  type MemoryStudioOptions,
  memoryStudioApi,
} from './ui/memory-api.js'
export { type MountedStudio, type MountStudioOptions, mountStudio } from './ui/mount.js'
export {
  onPageZoomChange,
  onPageZoomStep,
  PAGE_ZOOM_CHANGE_EVENT,
  PAGE_ZOOM_STEP_EVENT,
  pageZoomNow,
  startPageZoomInput,
  zoomCanvasBy,
} from './ui/page-zoom-input.js'
export {
  changeOf,
  guessBase,
  isZoomLevel,
  PAGE_ZOOM_LEVELS,
  type PageZoomBase,
  type PageZoomHints,
  type PageZoomSample,
  type PageZoomStep,
  snapZoom,
  stepOf,
  wheelDeltaFor,
  zoomOf,
} from './ui/page-zoom-levels.js'
export {
  createPageZoomRelay,
  type PageZoomRelay,
  type PageZoomRelayOptions,
  scaleHostContext,
  scaleViewSize,
} from './ui/page-zoom-relay.js'
export {
  isPageZoomFrame,
  PAGE_ZOOM_FRAME_NAME,
  type PageZoomShell,
  type PageZoomShellOptions,
  type PageZoomState,
  type PageZoomStorage,
  pageZoomSrcdoc,
  startPageZoomShell,
} from './ui/page-zoom-shell.js'
export { StudioApp, type StudioAppProps, type StudioView } from './ui/studio-app.js'
export { type StudioArtboards, useStudioArtboards } from './ui/use-studio-artboards.js'
