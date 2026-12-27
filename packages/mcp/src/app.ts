/// <reference types="node" />
// The Studio as an MCP App (the `io.modelcontextprotocol/ui` extension): the `ui://` resource that
// holds the View, the model's `canvas_open`, and the app-only `canvas_studio` over the Studio's
// backend. `createCanvasMcpServer` serves them when it gets `app`.
import {
  STUDIO_EXPORT_LIMIT,
  STUDIO_OPS,
  type StudioBackend,
  StudioError,
  type StudioErrorCode,
  type StudioOp,
  type StudioState,
} from '@canvas4agents/studio/server'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'

/** The MCP Apps extension's id, in the client's and the server's capabilities. */
export const MCP_APPS_EXTENSION = 'io.modelcontextprotocol/ui'
/** The media type of an MCP App's HTML resource. */
export const MCP_APP_MIME_TYPE = 'text/html;profile=mcp-app'

/**
 * Where artboards may load styles, scripts, fonts and images from inside the View: an artboard
 * (an `about:srcdoc` frame) gets the View's policy, so what is not listed here does not load.
 */
export const STUDIO_APP_DOMAINS: readonly string[] = [
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  'https://cdn.tailwindcss.com',
  'https://cdn.jsdelivr.net',
  'https://unpkg.com',
  'https://cdnjs.cloudflare.com',
  'https://images.unsplash.com',
  'https://picsum.photos',
  'https://fastly.picsum.photos',
]

export type CanvasAppOptions = {
  /** The Studio's backend (`createStudioBackend` in `@canvas4agents/studio/server`). */
  backend: StudioBackend
  /** The project the tools work on: its key in the backend's workspace. */
  projectKey: string
  /**
   * Its folder, for people and models: `canvas_open` names it, so a model with two canvas4agents
   * servers (two connectors) opens the one that holds the canvas asked for.
   */
  projectDirectory?: string
  /** The View's HTML (`STUDIO_MCP_APP_HTML`, read), or how to get it; read once. */
  html: string | (() => string | Promise<string>)
  /**
   * Told once a client is connected: its name and whether it declared the MCP Apps extension.
   * Information only (a log): the app is offered to every client, as some hosts show MCP Apps
   * without declaring the extension, and hosts without them ignore `_meta.ui`.
   */
  onClient?: (client: { name?: string; version?: string; declaresApps: boolean }) => void
  /**
   * `canvas_create` shows the View too (`_meta.ui.resourceUri`). Default `true`. Then a browser
   * Studio (`openEditor`) is not opened for a client that shows the View: one that declared MCP
   * Apps, or whose View already called `canvas_studio`.
   */
  onCreate?: boolean
  /** More origins artboards may load from (`https://cdn.example.com`), after {@link STUDIO_APP_DOMAINS}. */
  domains?: readonly string[]
  /** How the host should first show the View, a hint it may ignore. Default `fullscreen`. */
  preferredDisplayMode?: 'inline' | 'fullscreen'
  /**
   * In the resource's address with a hash of the HTML, so hosts that cache by address load a new
   * View (a new version, or a new build of the same one).
   */
  version?: string
}

/**
 * The address of the Studio View of a version and, with `hash` (`viewHash`), of that build of
 * it: a host that caches the View by address loads a rebuilt one with the same version too. With
 * `project` (its key), the View of that project: two servers on other projects (two connectors
 * in one chat) never share an address, so a host cannot show one's View with the other's data.
 */
export const studioResourceUri = (version: string, hash?: string, project?: string) =>
  `ui://canvas4agents/${project ? `${project}/` : ''}studio-${version}${hash ? `-${hash}` : ''}.html`

/** A short hash of the View's HTML (the first 10 hex digits of its SHA-256). */
export async function viewHash(html: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html))
  return Array.from(new Uint8Array(digest).slice(0, 5), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

/** Any version's address: a host that cached an older one still gets the current View. */
export const isStudioResourceUri = (uri: string) =>
  /^ui:\/\/canvas4agents\/(?:[0-9a-f]{12}\/)?studio-[^/]+\.html$/.test(uri)

/** The `<meta>` name that tells the View which project it belongs to (`studioViewHtml`). */
export const VIEW_PROJECT_META = 'canvas4agents-project'

/**
 * The View's HTML for a project: with `<meta name="canvas4agents-project" content="<key>">`, so the
 * View knows the project of the server that served it even when the host gives it no tool result
 * (or another tool's), and says so when the server answering it serves another project.
 */
export function studioViewHtml(html: string, project: string): string {
  if (!/^[0-9a-f]{12}$/.test(project)) return html
  const meta = `<meta name="${VIEW_PROJECT_META}" content="${project}">`
  const head = /<head[^>]*>/i.exec(html)
  if (!head) return `${meta}${html}`
  const at = head.index + head[0].length
  return `${html.slice(0, at)}${meta}${html.slice(at)}`
}

/** `_meta.ui` of the resource: the View's policy and how it is shown. */
export function studioResourceMeta(
  options: Pick<CanvasAppOptions, 'domains' | 'preferredDisplayMode'>,
) {
  const domains = [...new Set([...STUDIO_APP_DOMAINS, ...(options.domains ?? [])])]
  return {
    ui: {
      csp: { resourceDomains: domains },
      permissions: { clipboardWrite: {} },
      prefersBorder: false,
      availableDisplayModes: ['inline', 'fullscreen'],
      preferredDisplayMode: options.preferredDisplayMode ?? 'fullscreen',
    },
  }
}

/** `_meta` of a tool whose calls show the View. */
export const showsView = (uri: string) => ({ ui: { resourceUri: uri }, 'ui/resourceUri': uri })

/** Whether client capabilities declare MCP Apps with the HTML resource type. */
export function declaresMcpApps(capabilities: unknown): boolean {
  const extensions = (capabilities as { extensions?: Record<string, unknown> } | undefined)
    ?.extensions
  const ui = extensions?.[MCP_APPS_EXTENSION] as { mimeTypes?: unknown } | undefined
  return Array.isArray(ui?.mimeTypes) && ui.mimeTypes.includes(MCP_APP_MIME_TYPE)
}

/** The ops `canvas_studio` takes: the backend's, but `message` (the View has `ui/message`). */
export const CANVAS_STUDIO_OPS: readonly StudioOp[] = STUDIO_OPS.filter((op) => op !== 'message')

/** Largest `dataBase64` of a `saveExport` or `saveExportAs`. */
const BASE64_LIMIT = Math.ceil(STUDIO_EXPORT_LIMIT / 3) * 4

export const CANVAS_STUDIO_TOOL = {
  name: 'canvas_studio',
  title: 'Studio app',
  description:
    'Internal to the canvas4agents Studio app shown in this chat: the app calls it to read and ' +
    'save what the person sees and edits. A model must never call it: use the canvas_* tools.',
  inputSchema: {
    type: 'object' as const,
    properties: {
      op: { type: 'string', enum: [...CANVAS_STUDIO_OPS] },
    },
    required: ['op'],
    additionalProperties: true,
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
  _meta: { ui: { visibility: ['app'] } },
}

const errorResult = (code: StudioErrorCode | 'server_error', message: string): CallToolResult => ({
  content: [{ type: 'text', text: message }],
  structuredContent: { error: { code, message } },
  isError: true,
})

/**
 * Runs a `canvas_studio` call (`{ op, ...args }`) on the backend: the op's result as
 * `structuredContent` (`{ result }` when it is not an object), a refusal as a tool error with the
 * `StudioError` code. `saveExport`, `saveExportAs` and `saveStill` take the file as `dataBase64`, and
 * `readStill` answers it so.
 */
export async function runCanvasStudio(
  backend: StudioBackend,
  input: Record<string, unknown>,
): Promise<CallToolResult> {
  const { op, dataBase64, ...args } = input
  try {
    if (typeof op !== 'string' || !(CANVAS_STUDIO_OPS as readonly string[]).includes(op)) {
      throw new StudioError('bad_input', `unknown op "${String(op)}"`)
    }
    if (op === 'saveExport' || op === 'saveExportAs' || op === 'saveStill') {
      if (typeof dataBase64 !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(dataBase64)) {
        throw new StudioError('bad_input', 'dataBase64 must be the file in base64')
      }
      if (dataBase64.length > BASE64_LIMIT) {
        throw new StudioError('too_large', `larger than ${STUDIO_EXPORT_LIMIT / 1024 / 1024} MB`)
      }
      args.data = new Uint8Array(Buffer.from(dataBase64, 'base64'))
    }
    const result = await backend.run(op, args)
    if (op === 'readStill' && result) {
      const { data, ...still } = result as { data: Uint8Array }
      const dataBase64 = Buffer.from(data).toString('base64')
      return {
        content: [{ type: 'text', text: 'readStill: done' }],
        structuredContent: { ...still, dataBase64 },
      }
    }
    const structured =
      result && typeof result === 'object' && !Array.isArray(result)
        ? (result as Record<string, unknown>)
        : { result: result ?? null }
    return { content: [{ type: 'text', text: `${op}: done` }], structuredContent: structured }
  } catch (error) {
    if (error instanceof StudioError) return errorResult(error.code, error.message)
    const text = error instanceof Error ? error.message : String(error)
    return errorResult('server_error', (text.split('\n')[0] ?? '').slice(0, 200) || 'server error')
  }
}

export const CANVAS_OPEN_TOOL = {
  name: 'canvas_open',
  title: 'Open the Studio',
  description:
    'Show the canvas4agents Studio in this chat, on a canvas file (default: the one the ' +
    'Studio showed last): the person sees the artboards and edits them by hand, while you keep ' +
    'working with the canvas_* tools. Call it when they want to see or edit the canvas.',
  inputSchema: {
    type: 'object' as const,
    properties: {
      file: { type: 'string', description: 'A canvas file of the project, by slug or name.' },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true },
}

/**
 * `canvas_open` of a project: its description names the project's folder and says to open the
 * server that holds the canvas asked for, as a chat may have two canvas4agents servers.
 */
export function canvasOpenTool(directory?: string) {
  if (!directory) return CANVAS_OPEN_TOOL
  return {
    ...CANVAS_OPEN_TOOL,
    description: `${CANVAS_OPEN_TOOL.description} This server's project is the folder ${directory}; if the canvas asked for is not one of its files (canvas_list), it is another server's.`,
  }
}

/** What `canvas_open` answers: the project, the file shown and its artboards, without HTML. */
export type CanvasOpenResult = {
  project: string
  /** The project's folder. */
  directory?: string
  /** The project's files, by name. */
  files?: string[]
  file: { key: string; slug: string; name: string }
  artboards: { id: string; name: string; version: string; group?: string }[]
}

/** `canvas_open`: the View then reads the rest through `canvas_studio`. */
export async function runCanvasOpen(
  backend: StudioBackend,
  projectKey: string,
  slug: string | undefined,
): Promise<CallToolResult> {
  const state: StudioState = await backend.state({ project: projectKey, slug: slug ?? null })
  const project = state.projects.find((entry) => entry.key === projectKey)
  if (!project) throw new Error('The project is not in the Studio.')
  const files = project.files.map((entry) => entry.name)
  const opened: CanvasOpenResult = {
    project: project.key,
    ...(project.directory ? { directory: project.directory } : {}),
    files,
    file: project.file,
    artboards: project.artboards.map(({ id, name, version, group }) => ({
      id,
      name,
      version,
      ...(group ? { group } : {}),
    })),
  }
  const count = opened.artboards.length
  return {
    content: [
      {
        type: 'text',
        text:
          `Opened the Studio on "${project.file.name}" (${count} artboard${count === 1 ? '' : 's'})` +
          `${project.directory ? ` of the project in ${project.directory}` : ''}. Its files: ${files.join(', ')}.`,
      },
    ],
    structuredContent: opened,
  }
}
