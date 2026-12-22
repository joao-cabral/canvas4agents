/// <reference types="node" />
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import {
  CallToolRequestSchema,
  type CallToolResult,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListResourcesRequestSchema,
  ListResourceTemplatesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
  type ServerCapabilities,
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
import {
  CANVAS_STUDIO_TOOL,
  type CanvasAppOptions,
  canvasOpenTool,
  declaresMcpApps,
  isStudioResourceUri,
  MCP_APP_MIME_TYPE,
  MCP_APPS_EXTENSION,
  runCanvasOpen,
  runCanvasStudio,
  showsView,
  studioResourceMeta,
  studioResourceUri,
  studioViewHtml,
  viewHash,
} from './app.js'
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
  /**
   * The Studio as an MCP App for clients that show them: the `ui://` resource, `canvas_open`
   * and the app-only `canvas_studio` over the Studio's backend. Needs a workspace project.
   */
  app?: CanvasAppOptions
  /**
   * A line for the agent to pass on (a new version), or nothing for now: added to the result of
   * the next tool call that worked. Asked at every call, so it says each thing once.
   */
  notice?: () => string | undefined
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
 * check), canvas_comments, canvas_reply_comment, canvas_components, canvas_capture (which
 * needs a live editor) and, on a project, canvas_arrange, and the design skill as a prompt. Connect it to any transport.
 */
/** Apps whose View called `canvas_studio`: their clients show the View. */
const viewsSeen = new WeakSet<CanvasAppOptions>()

export function createCanvasMcpServer(options: CanvasMcpOptions): Server {
  const activity = options.activity ?? options.live?.activity
  const projectKey = options.projectKey ?? 'canvas4agents'
  const project = projectOf(options)
  const { app } = options
  const version = options.version ?? '0.0.0'
  const viewVersion = app?.version ?? version
  const onCreate = app?.onCreate !== false
  // `server` is set below; the tools only ask once a client is connected.
  let server: Server | undefined
  /**
   * Whether this client shows the View, as far as the server can tell: it declared MCP Apps, or
   * a View of this app called `canvas_studio`. Some hosts
   * show apps without declaring the extension, so the app is offered either way; this only
   * decides whether `canvas_create` also opens a browser Studio.
   */
  const showsApp = (): boolean =>
    Boolean(app) &&
    (declaresMcpApps(server?.getClientCapabilities()) || (app !== undefined && viewsSeen.has(app)))
  const hooks = options.hooks
  const openEditor = hooks?.openEditor
  const tools = createCanvasTools({
    ...(activity
      ? { onActivity: (event) => void activity.publish({ ...event, project: projectKey }) }
      : {}),
    ...hooks,
    // In a client that shows the App, canvas_create shows the Studio there: no browser window.
    ...(openEditor
      ? {
          openEditor: async (file, artboards) => {
            if (onCreate && showsApp()) return
            await openEditor(file, artboards)
          },
        }
      : {}),
    project,
    ...(options.live ? { live: options.live } : {}),
    ...(options.tools ? { options: options.tools } : {}),
  })
  let html: Promise<string> | undefined
  const viewHtml = () => {
    const source = app?.html ?? ''
    html ??= Promise.resolve(typeof source === 'function' ? source() : source).then((text) =>
      app ? studioViewHtml(text, app.projectKey) : text,
    )
    // A failed read is tried again on the next request.
    html.catch(() => {
      html = undefined
    })
    return html
  }
  /**
   * The View's address: the version and a hash of the HTML, the same in `resources/list` and
   * the tools' `_meta.ui.resourceUri`. Without the HTML (a failed read), the version alone.
   */
  const resourceUri = async () => {
    try {
      return studioResourceUri(viewVersion, await viewHash(await viewHtml()), app?.projectKey)
    } catch {
      return studioResourceUri(viewVersion, undefined, app?.projectKey)
    }
  }
  server = new Server(
    { name: options.name ?? 'canvas4agents', version },
    {
      capabilities: {
        tools: {},
        ...(options.skillPrompt === false ? {} : { prompts: {} }),
        ...(app ? { resources: {}, extensions: { [MCP_APPS_EXTENSION]: {} } } : {}),
      } as ServerCapabilities,
    },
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
  if (app) {
    const connected = server
    connected.oninitialized = () => {
      const client = connected.getClientVersion()
      app.onClient?.({
        ...(client?.name ? { name: client.name } : {}),
        ...(client?.version ? { version: client.version } : {}),
        declaresApps: declaresMcpApps(connected.getClientCapabilities()),
      })
    }
    server.setRequestHandler(ListResourcesRequestSchema, async () => ({
      resources: [
        {
          uri: await resourceUri(),
          name: 'canvas4agents Studio',
          description: 'The Studio, shown in the chat: the artboards of the project.',
          mimeType: MCP_APP_MIME_TYPE,
          _meta: studioResourceMeta(app),
        },
      ],
    }))
    server.setRequestHandler(ListResourceTemplatesRequestSchema, async () => ({
      resourceTemplates: [],
    }))
    server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
      if (!isStudioResourceUri(request.params.uri)) {
        throw new Error(`No resource "${request.params.uri}".`)
      }
      return {
        contents: [
          {
            uri: request.params.uri,
            mimeType: MCP_APP_MIME_TYPE,
            text: await viewHtml(),
            _meta: studioResourceMeta(app),
          },
        ],
      }
    })
  }
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const view = app ? showsView(await resourceUri()) : undefined
    return {
      tools: [
        ...tools.map((tool) => ({
          name: tool.name,
          title: tool.title,
          description: tool.description,
          inputSchema: tool.input as { type: 'object'; [key: string]: unknown },
          annotations: tool.readOnly
            ? { readOnlyHint: true }
            : { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
          ...(view && onCreate && tool.name === 'canvas_create' ? { _meta: view } : {}),
        })),
        ...(view
          ? [{ ...canvasOpenTool(app?.projectDirectory), _meta: view }, CANVAS_STUDIO_TOOL]
          : []),
      ],
    }
  })
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name } = request.params
    const input = request.params.arguments ?? {}
    if (app && (name === 'canvas_open' || name === 'canvas_studio')) {
      if (name === 'canvas_studio') {
        viewsSeen.add(app)
        return runCanvasStudio(app.backend, input)
      }
      try {
        const ref = input.file
        if (ref !== undefined && typeof ref !== 'string') throw new Error('file must be a string.')
        const file = ref ? await project.file(ref) : undefined
        if (ref && !file) {
          const files = (await project.files()).map((entry) => entry.name).join(', ')
          throw new Error(`No file "${ref}". The files: ${files}.`)
        }
        return await runCanvasOpen(app.backend, app.projectKey, file?.slug)
      } catch (error) {
        return failure(error)
      }
    }
    const tool = tools.find((entry) => entry.name === name)
    if (!tool) return failure(new Error(`No tool "${name}".`))
    const problem = validateInput(tool.input, input)
    if (problem) return failure(new Error(problem))
    try {
      const output = result(await tool.run(input))
      const notice = output.isError ? undefined : options.notice?.()
      if (notice) output.content.push({ type: 'text', text: notice })
      // The View that canvas_create shows learns its project from this result.
      if (app && tool.name === 'canvas_create' && !output.isError) {
        return { ...output, structuredContent: { project: app.projectKey } }
      }
      return output
    } catch (error) {
      return failure(error)
    }
  })
  return server
}
