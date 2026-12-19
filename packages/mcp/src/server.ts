/// <reference types="node" />
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js'
import {
  type ActivityHub,
  type CanvasTool,
  type CanvasToolsDeps,
  type CanvasToolsOptions,
  createCanvasTools,
  type DocumentStore,
  liveProject,
  storeProject,
  type ToolProject,
  validateInput,
} from 'canvas4agents/agent'
import { type LiveHub, notConnected } from './live-hub.js'
import { SKILL_NAME, skillDescription, skillText } from './skill.js'

export type CanvasMcpOptions = {
  /** The canvas files: a workspace project (`toolProject` in `@canvas4agents/workspace`) or your own. */
  project?: ToolProject
  /** A plain store as a project of one file (`storeProject`), when there is no `project`. */
  store?: DocumentStore
  /**
   * Live editors: the source of truth for the files they show; canvas_capture needs them.
   * Alone (no project or store), the tools work on what the editors show.
   */
  live?: LiveHub
  /** Tool texts and limits (proposals, the editor's name, the insert limit…). */
  tools?: CanvasToolsOptions
  /**
   * Where each call's start and end events go (an editor shows the agent's cursor from them).
   * Default: the live hub's (`live.activity`), so editors connected to it show them.
   */
  activity?: ActivityHub
  /** The project's key in activity events. Default "canvas4agents". */
  projectKey?: string
  /** More hooks for the tools (open the editor, a design check…); `onActivity` replaces `activity`. */
  hooks?: Omit<CanvasToolsDeps, 'project' | 'live' | 'options'>
  /**
   * Serves the design skill as the MCP prompt `canvas4agents-design`, for clients without
   * skills. Default `true`.
   */
  skillPrompt?: boolean
  name?: string
  version?: string
}

function result(output: Awaited<ReturnType<CanvasTool['run']>>): CallToolResult {
  const content: CallToolResult['content'] = []
  if (output.image) {
    content.push({ type: 'image', data: output.image.data, mimeType: output.image.mimeType })
  }
  content.push({ type: 'text', text: output.text })
  return { content, ...(output.isError ? { isError: true } : {}) }
}

const failure = (error: unknown): CallToolResult => ({
  content: [
    {
      type: 'text',
      text: JSON.stringify(
        { error: error instanceof Error ? error.message : String(error) },
        null,
        2,
      ),
    },
  ],
  isError: true,
})

/** The project the options describe. */
export function projectOf(
  options: Pick<CanvasMcpOptions, 'project' | 'store' | 'live'>,
): ToolProject {
  if (options.project) return options.project
  if (options.store) return storeProject(options.store)
  if (options.live) return liveProject(options.live, { notConnected })
  throw new Error('Pass a project, a store or a live hub.')
}

/**
 * An MCP server with the canvas tools (`createCanvasTools` in `canvas4agents/agent`):
 * canvas_create, canvas_list, canvas_read, canvas_describe, canvas_apply (with the version
 * check), canvas_comments, canvas_reply_comment, canvas_components and canvas_capture (which
 * needs a live editor), and the design skill as a prompt. Connect it to any transport.
 */
export function createCanvasMcpServer(options: CanvasMcpOptions): Server {
  const activity = options.activity ?? options.live?.activity
  const projectKey = options.projectKey ?? 'canvas4agents'
  const tools = createCanvasTools({
    ...(activity
      ? { onActivity: (event) => void activity.publish({ ...event, project: projectKey }) }
      : {}),
    ...options.hooks,
    project: projectOf(options),
    ...(options.live ? { live: options.live } : {}),
    ...(options.tools ? { options: options.tools } : {}),
  })
  const server = new Server(
    { name: options.name ?? 'canvas4agents', version: options.version ?? '0.0.0' },
    { capabilities: { tools: {}, ...(options.skillPrompt === false ? {} : { prompts: {} }) } },
  )
  if (options.skillPrompt !== false) {
    server.setRequestHandler(ListPromptsRequestSchema, async () => ({
      prompts: [
        { name: SKILL_NAME, title: 'Design on the canvas', description: skillDescription() },
      ],
    }))
    server.setRequestHandler(GetPromptRequestSchema, async (request) => {
      if (request.params.name !== SKILL_NAME) {
        throw new Error(`No prompt "${request.params.name}".`)
      }
      return {
        description: skillDescription(),
        messages: [{ role: 'user', content: { type: 'text', text: skillText() } }],
      }
    })
  }
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.input as { type: 'object'; [key: string]: unknown },
      annotations: tool.readOnly
        ? { readOnlyHint: true }
        : { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    })),
  }))
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = tools.find((entry) => entry.name === request.params.name)
    if (!tool) return failure(new Error(`No tool "${request.params.name}".`))
    const input = request.params.arguments ?? {}
    const problem = validateInput(tool.input, input)
    if (problem) return failure(new Error(problem))
    try {
      return result(await tool.run(input))
    } catch (error) {
      return failure(error)
    }
  })
  return server
}
