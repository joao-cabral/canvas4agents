// The Studio's backend through an MCP App's host: each method calls the server's app-only tool
// `canvas_studio` (`{ op, ...args }`), which runs `createStudioBackend` in `@canvas4agents/mcp`.
import {
  type ActivityState,
  type AgentEvent,
  type Draft,
  EMPTY_ACTIVITY,
  reduceActivity,
} from 'canvas4agents/agent'
import type {
  StudioApi,
  StudioArrangeResult,
  StudioArtboard,
  StudioCapture,
  StudioCaptureRequest,
  StudioExport,
  StudioFile,
  StudioKeepResult,
  StudioPlace,
  StudioSaveAsResult,
  StudioSaveResult,
  StudioShare,
  StudioSignIn,
  StudioState,
} from '../api.js'
import { base64Of, bytesOf } from './base64.js'

/** What `mcpStudioApi` needs of an ext-apps `App`: tool calls through the host. */
export type McpToolCaller = {
  callServerTool(params: { name: string; arguments?: Record<string, unknown> }): Promise<{
    content?: readonly unknown[]
    structuredContent?: unknown
    isError?: boolean | undefined
  }>
}

export type McpStudioOptions = {
  /** The server's app tool. Default `canvas_studio`. */
  tool?: string
  /**
   * How often the agent's activity is read, in ms. Default 1000. The server keeps an event for
   * about 5 s, so a longer interval loses some.
   */
  activityInterval?: number
}

/** The tool's refusal, with the `StudioError` code (`not_found`, `conflict`…). */
export class McpStudioError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'McpStudioError'
    this.code = code
  }
}

const ACTIVITY_MS = 1000
/** While the page is hidden: still under the server's 5 s replay window. */
const HIDDEN_ACTIVITY_MS = 3000

type WireActivity = {
  status: ActivityState['status']
  drafts: Draft[]
  events: AgentEvent[]
  captures?: StudioCaptureRequest[]
}

const textOf = (content: readonly unknown[] | undefined) => {
  const item = content?.find(
    (entry): entry is { type: 'text'; text: string } =>
      Boolean(entry) &&
      (entry as { type?: unknown }).type === 'text' &&
      typeof (entry as { text?: unknown }).text === 'string',
  )
  return item?.text
}

/**
 * {@link StudioApi} over an MCP App's host (`new App(…)` from `@modelcontextprotocol/ext-apps`,
 * connected): every method is a `canvas_studio` call. A refusal rejects with an
 * {@link McpStudioError} carrying the server's text; `activity` reads the agent's activity every
 * second (the host has no stream), `saveExport` and `saveExportAs` send the file in base64.
 */
export function mcpStudioApi(app: McpToolCaller, options: McpStudioOptions = {}): StudioApi {
  const tool = options.tool ?? 'canvas_studio'
  const interval = options.activityInterval ?? ACTIVITY_MS

  async function call<T>(op: string, args: Record<string, unknown>): Promise<T> {
    const answer = await app.callServerTool({ name: tool, arguments: { op, ...args } })
    const content = answer.structuredContent as Record<string, unknown> | undefined
    if (answer.isError) {
      const error = content?.error as { code?: unknown; message?: unknown } | undefined
      const text =
        typeof error?.message === 'string'
          ? error.message
          : (textOf(answer.content) ?? `${op} failed`)
      throw new McpStudioError(typeof error?.code === 'string' ? error.code : 'error', text)
    }
    if (content && Object.keys(content).length === 1 && 'result' in content) {
      return content.result as T
    }
    return content as T
  }
  /** An op whose result is empty (the tool answers `{ result: null }`). */
  const run = async (op: string, args: Record<string, unknown>) => {
    await call<unknown>(op, args)
  }

  // Who draws the agent's captures per project (they come with the activity).
  const drawers = new Map<string, (request: StudioCaptureRequest) => Promise<StudioCapture>>()
  const answerCapture = async (project: string, request: StudioCaptureRequest) => {
    const draw = drawers.get(project)
    try {
      if (!draw) throw new Error('The Studio in the chat cannot capture yet.')
      const capture = await draw(request)
      await run('captured', { project, requestId: request.requestId, capture })
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error)
      await run('captured', { project, requestId: request.requestId, error: text }).catch(() => {})
    }
  }

  return {
    async state(project, file, scope) {
      const state = await call<StudioState>('state', {
        ...(project ? { project } : {}),
        ...(project && file ? { slug: file } : {}),
        ...(scope?.only ? { only: true } : {}),
      })
      // The View cannot reach a live hub: activity comes through `activity`.
      return { ...state, hubPort: null }
    },

    createFile: (project, input) => call<StudioFile>('createFile', { project, ...input }),
    renameFile: (project, slug, name) => call<StudioFile>('renameFile', { project, slug, name }),
    deleteFile: (project, slug) => run('deleteFile', { project, slug }),
    openFile: (project, slug) => run('openFile', { project, slug }),

    async readArtboard(file, id) {
      const answer = await call<{ html: string; version: string } | null>('readArtboard', {
        file,
        id,
      })
      return answer ?? undefined
    },
    saveArtboard: (file, id, html, baseVersion, seen) =>
      call<StudioSaveResult>('saveArtboard', { file, id, html, baseVersion, seen: [...seen] }),
    createArtboard: (file, input) => call<StudioArtboard>('createArtboard', { file, ...input }),
    renameArtboard: (file, id, name) => call<StudioArtboard>('renameArtboard', { file, id, name }),
    syncScreen: (file, id) => call<StudioArtboard>('syncScreen', { file, id }),
    captionArtboard: (file, id, caption) =>
      call<StudioArtboard>('captionArtboard', { file, id, caption }),
    deleteArtboard: (file, id) => run('deleteArtboard', { file, id }),

    keepProposal: (file, id, options) =>
      call<StudioKeepResult>('keepProposal', {
        file,
        id,
        ...(options?.replaceCurrent ? { replaceCurrent: true } : {}),
      }),
    arrange: (file, moves, baseVersion) =>
      call<StudioArrangeResult>('arrange', { file, moves: [...moves], baseVersion }),
    restoreProposals: (file, trash) =>
      call<{ restored: string[] }>('restoreProposals', { file, trash }),

    dismissUpdate: (version) => run('dismissUpdate', { version }),

    async comments(file) {
      const answer = await call<{ comments?: unknown[] }>('comments', { file })
      return Array.isArray(answer?.comments) ? answer.comments : []
    },
    saveComments: (file, comments) => run('saveComments', { file, comments: [...comments] }),

    async readStill(file, key) {
      const answer = await call<{
        dataBase64?: string
        type: string
        pageHeight: number
        height: number
      } | null>('readStill', { file, key })
      if (!answer?.dataBase64) return undefined
      const { type, pageHeight, height } = answer
      return { blob: new Blob([bytesOf(answer.dataBase64)], { type }), pageHeight, height }
    },
    async saveStill(file, key, { blob, pageHeight, height }) {
      await run('saveStill', { file, key, pageHeight, height, dataBase64: await base64Of(blob) })
    },

    share: (file, artboards) => call<StudioShare>('share', { file, artboards: [...artboards] }),
    stopSharing: (file) => run('stopSharing', { file }),
    signInToShare: () => call<StudioSignIn>('signInToShare', {}),
    signOutOfShare: () => run('signOutOfShare', {}),

    moveCanvas: (project, to) => call<StudioPlace>('moveCanvas', { project, to }),

    components: (project) =>
      call<Awaited<ReturnType<StudioApi['components']>>>('components', { project }),

    activity(project, listener) {
      let state: ActivityState = EMPTY_ACTIVITY
      let since = 0
      let stopped = false
      let timer: ReturnType<typeof setTimeout> | undefined
      let told = ''
      const tick = async () => {
        try {
          const answer = await call<WireActivity>('activity', { project, since })
          if (stopped) return
          for (const request of answer.captures ?? []) void answerCapture(project, request)
          let next = reduceActivity(state, { type: 'status', status: answer.status })
          for (const event of answer.events ?? []) {
            next = reduceActivity(next, { type: 'agent', event })
            if (event.id > since) since = event.id
          }
          // The drafts now: one that ended is no longer listed.
          next = { ...next, drafts: answer.drafts ?? [] }
          state = next
          const signature = JSON.stringify([next.status, next.events.at(-1)?.id, next.drafts])
          if (signature !== told) {
            told = signature
            listener(next)
          }
        } catch (error) {
          // A server without an activity hub: nothing to show, stop asking.
          if (error instanceof McpStudioError && error.code === 'not_found') return
        }
        if (stopped) return
        const hidden = typeof document !== 'undefined' && document.hidden
        timer = setTimeout(
          () => void tick(),
          hidden ? Math.max(interval, HIDDEN_ACTIVITY_MS) : interval,
        )
      }
      void tick()
      return () => {
        stopped = true
        clearTimeout(timer)
      }
    },

    onCaptureRequest(project, draw) {
      drawers.set(project, draw)
      return () => {
        if (drawers.get(project) === draw) drawers.delete(project)
      }
    },

    async stop(project) {
      const answer = await call<{ stopped?: number }>('stop', { project })
      return answer?.stopped ?? 0
    },

    async exports(project) {
      const answer = await call<{ exports?: StudioExport[]; open?: boolean }>('exports', {
        project,
      })
      return {
        exports: Array.isArray(answer?.exports) ? answer.exports : [],
        open: answer?.open === true,
      }
    },
    async saveExport(project, name, blob) {
      return call<StudioExport>('saveExport', {
        project,
        name,
        dataBase64: await base64Of(blob),
      })
    },
    async saveExportAs(project, name, blob) {
      return call<StudioSaveAsResult>('saveExportAs', {
        project,
        name,
        dataBase64: await base64Of(blob),
      })
    },
    openExport: (project, path) => run('openExport', { project, path }),
    revealExport: (project, path) => run('revealExport', { project, path }),
  }
}
