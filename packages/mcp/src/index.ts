/**
 * MCP server for canvas4agents (Node). Serves the canvas tools (`createCanvasTools` in
 * `canvas4agents/agent`) over a project's canvas files (`@canvas4agents/workspace`), the HTML
 * files of a folder (`createDirectoryStore`) or what a browser editor shows (`startLiveHub`). The
 * CLI is `canvas4agents-mcp`.
 */
export {
  CANVAS_STUDIO_OPS,
  type CanvasAppOptions,
  type CanvasOpenResult,
  canvasOpenTool,
  MCP_APP_MIME_TYPE,
  MCP_APPS_EXTENSION,
  STUDIO_APP_DOMAINS,
  studioResourceUri,
  studioViewHtml,
  VIEW_PROJECT_META,
  viewHash,
} from './app.js'
export {
  createDirectoryStore,
  type DirectoryStore,
  type DirectoryStoreOptions,
} from './directory-store.js'
export {
  type LiveEditorsView,
  type LiveHub,
  type LiveHubOptions,
  startLiveHub,
} from './live-hub.js'
export { type CanvasMcpOptions, createCanvasMcpServer, projectOf } from './server.js'
export {
  type InstallSkillResult,
  installSkill,
  SKILL_DIR,
  SKILL_NAME,
  type SkillAgent,
  skillDescription,
  skillsFolder,
  skillText,
} from './skill.js'
export {
  createUpdateCheck,
  type UpdateCheck,
  type UpdateCheckOptions,
  type UpdateSteps,
  updateSteps,
  updateText,
} from './update-check.js'
