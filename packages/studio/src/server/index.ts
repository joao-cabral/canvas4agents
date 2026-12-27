/// <reference types="node" />
/**
 * The Studio's local server (Node): the app and its API on `127.0.0.1`, over the projects of a
 * `Workspace` from `@canvas4agents/workspace`.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createStudioHandler, type StudioHandlerOptions } from './handler.js'

export {
  BLANK_ARTBOARD,
  BLANK_ARTBOARD_HEIGHT,
  STUDIO_DOCUMENT_LIMIT,
  STUDIO_EXPORT_LIMIT,
  STUDIO_MESSAGE_LIMIT,
  type StudioState,
  type StudioUpdate,
} from '../api.js'
export {
  createStudioBackend,
  STUDIO_ERROR_STATUS,
  STUDIO_OPS,
  type StudioActivity,
  type StudioBackend,
  type StudioBackendOptions,
  StudioError,
  type StudioErrorCode,
  type StudioOp,
  type StudioOpArgs,
  type StudioOpResult,
  type StudioOps,
} from './backend.js'
export {
  CAPTURE_NOT_OPEN,
  CaptureQueue,
  type CaptureRequest,
  captureThroughChat,
} from './captures.js'
export {
  createStudioHandler,
  STUDIO_APP_ROOT,
  STUDIO_MCP_APP_HTML,
  type StudioHandlerOptions,
} from './handler.js'
export { type OpenerCommand, openerCommand, openOnThisMachine } from './opener.js'
export {
  createReviewLinks,
  ReviewError,
  type ReviewLinks,
  type ReviewLinksOptions,
  reviewLinksFile,
} from './review-links.js'
export {
  DIALOG_CONFIRMS_OVERWRITE,
  type DialogOutcome,
  type DialogRunner,
  onPath,
  parseSaveDialog,
  runDialog,
  SAVE_DIALOG_TIMEOUT,
  type SaveDialogAnswer,
  type SaveDialogChoice,
  type SaveDialogCommand,
  type SaveDialogRequest,
  type SaveDialogTool,
  type ShowSaveDialogOptions,
  saveDialogCommand,
  saveDialogTool,
  showSaveDialog,
  withExtension,
} from './save-dialog.js'
export { createStillFiles, type StillFile, type StillFiles } from './still-files.js'

export type StudioServerOptions = Omit<StudioHandlerOptions, 'origin'> & {
  /** Default 0: a free port. */
  port?: number
  /** Default `127.0.0.1`. The Studio has no login: keep it on this machine. */
  host?: string
  log?: (message: string) => void
}

export type StudioServer = {
  /** `http://127.0.0.1:<port>/` */
  readonly url: string
  readonly port: number
  readonly server: Server
  /**
   * Serves with new options from now on (a host that reloads its code keeps the port and the
   * open pages).
   */
  setOptions(options: Omit<StudioHandlerOptions, 'origin'>): void
  close(): Promise<void>
}

/** Starts the Studio server. */
export async function startStudioServer(options: StudioServerOptions): Promise<StudioServer> {
  const { port = 0, host = '127.0.0.1', log, ...rest } = options
  let url = ''
  const handler = (next: Omit<StudioHandlerOptions, 'origin'>) =>
    createStudioHandler({
      ...(log
        ? {
            onError: (error: unknown, request: IncomingMessage) =>
              log(`${request.method} ${request.url} failed: ${String(error)}`),
          }
        : {}),
      ...next,
      origin: () => url,
    })
  let handle = handler(rest)
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    // The handler answers its own failures; this only guards against one in that answer.
    handle(req, res).catch(() => {
      if (res.headersSent) res.destroy()
      else res.writeHead(500).end()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => resolve())
  })
  const bound = (server.address() as AddressInfo).port
  url = `http://${host.includes(':') ? `[${host}]` : host}:${bound}/`
  log?.(`studio at ${url}`)
  return {
    url,
    port: bound,
    server,
    setOptions(next) {
      handle = handler(next)
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections()
        server.close(() => resolve())
      }),
  }
}

/** The Studio's address on a project (and one of its files, a slug) when given. */
export function studioUrl(base: string, project?: string, file?: string): string {
  if (!project) return base
  const query = new URLSearchParams({ canvas: project, ...(file ? { file } : {}) })
  return `${base}?${query}`
}
