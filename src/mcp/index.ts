/**
 * MCP server for canvas4agents (Node). Serves the agent contract over documents in a folder
 * (`createDirectoryStore`) or open in a browser editor (`startLiveHub`). The CLI is
 * `canvas4agents-mcp`.
 */
export {
  createDirectoryStore,
  type DirectoryStoreOptions,
} from './directory-store.js'
export { type LiveHub, type LiveHubOptions, startLiveHub } from './live-hub.js'
export { type CanvasMcpOptions, createCanvasMcpServer } from './server.js'
