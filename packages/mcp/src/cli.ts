#!/usr/bin/env node
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import {
  CaptureQueue,
  captureThroughChat,
  createReviewLinks,
  createStudioBackend,
  STUDIO_MCP_APP_HTML,
  startStudioServer,
  studioUrl,
} from '@canvas4agents/studio/server'
import { toolProject, Workspace, writeFileAt, writeProjectFile } from '@canvas4agents/workspace'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  ActivityHub,
  DEFAULT_LIVE_PORT,
  DesignFindings,
  storeProject,
  type ToolProject,
} from 'canvas4agents/agent'
import type { CanvasAppOptions } from './app.js'
import { createDirectoryStore } from './directory-store.js'
import { type LiveHub, startLiveHub } from './live-hub.js'
import { editorOpener, openBrowser } from './open-browser.js'
import { projectFolder } from './project-folder.js'
import { reviewServiceUrl } from './review-service.js'
import { type CanvasMcpOptions, createCanvasMcpServer } from './server.js'
import { installSkillCommand } from './skill.js'
import { createUpdateCheck, updateSteps, updateText } from './update-check.js'

const HELP = `canvas4agents-mcp: MCP server for editing HTML documents with version checks.

Usage:
  canvas4agents-mcp --project [<folder>]  canvas files of a project
  canvas4agents-mcp --project --live      the same, and the browser editor shows them live
  canvas4agents-mcp --studio [<folder>]   the same, with the Studio app to see and edit them
  canvas4agents-mcp --live [--port 4747]  artboards open in the browser editor
  canvas4agents-mcp --dir <folder>        the .html files in the folder
  canvas4agents-mcp install-skill [--claude] [--codex] [--project] [--dir <skills folder>]
                                          copy the canvas4agents-design skill to an agent

Options:
  --project [<folder>]    Serve a project's canvas files (default: the current folder, or
                          ~/canvas4agents when that is /, not writable, the home folder or a
                          hidden folder in it, as desktop apps start servers there).
                          The canvas is on this computer, out of Git, the same for every
                          session and Git worktree of the project; or in the project's
                          .canvas4agents folder when it has one there. The Studio moves it.
  --folder <path>         Keep the canvas in this folder of the project, always.
  --studio [<folder>]     A project with the live editor and the Studio app on this machine
                          (implies --project and --live). The agent's tools give the Studio's
                          address, and the browser opens on it when the agent creates
                          artboards and no Studio is open.
  --studio-port <n>       The Studio's port. Default: a free one.
  --no-open               With --studio: never open the browser.
  --no-app                With --project or --studio: no Studio app. By default the Studio is
                          offered as an MCP App (preview): canvas_open, the app-only
                          canvas_studio and the ui:// resource. Chat clients that show MCP Apps
                          show it; others ignore it and show the tools' text.
  --app-domain <origin>   With the app: another https origin artboards may load styles, scripts,
                          fonts and images from (repeatable). Common CDNs and image hosts are in.
  --no-app-on-create      With the app: canvas_create does not show it (only canvas_open does).
                          By default it does, and --studio then opens no browser for a client
                          that shows the app (it declared MCP Apps, or its app called the server).
  --app-display <mode>    How the host should first show the app: fullscreen (default) or
                          inline. A hint; hosts may ignore it.
  --no-design-check       No built-in design check. By default the results of canvas_create and
                          canvas_apply list what it finds (corners that do not follow the box
                          around them, emoji as icons, placeholder content…), and the Studio
                          shows it on the artboards.
  --dir <folder>          Serve the HTML files under this folder.
  --live                  Open a WebSocket for the browser editor (canvas4agents/react). With
                          --project, the editor is the source of truth for the file it shows.
  --port <n>              WebSocket port in live mode. Default ${DEFAULT_LIVE_PORT}.
  --allow-origin <url>    Page origin allowed to connect in live mode (repeatable).
                          Default: any localhost origin.
  --http <port>           Serve MCP over streamable HTTP at http://127.0.0.1:<port>/mcp
                          instead of stdio.
  --allow-host <host>     With --http: another Host header to accept (repeatable), such as a
                          tunnel's host for clients that only reach servers on the internet.
                          Anyone who reaches that host can use the server.
  --no-update-check       Do not ask npm (once a day) whether there is a newer version. The
                          NO_UPDATE_NOTIFIER environment variable does the same.
  -h, --help              Show this help.

install-skill copies the design skill into Claude Code's (~/.claude/skills) or Codex's
(~/.agents/skills) skills folder, the project's with --project (.claude/skills, .agents/skills),
or any --dir; --force replaces a copy. With none of them it prints where it would go.

Environment:
  CANVAS4AGENTS_REVIEW_URL=off
                          No Share button (review links) in the Studio. Nothing is sent to the
                          review service until you sign in from Share. Always off with --http.
                          An address instead of off uses another review service.
  CANVAS4AGENTS_HOME      Your folder of canvases, and of the comments of review links.
                          Default ~/.canvas4agents.
`

const log = (message: string) => process.stderr.write(`[canvas4agents] ${message}\n`)

function packageVersion(): string {
  try {
    const url = new URL('../package.json', import.meta.url)
    return (JSON.parse(readFileSync(url, 'utf8')) as { version?: string }).version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      project: { type: 'boolean' },
      studio: { type: 'boolean' },
      'studio-port': { type: 'string' },
      'no-open': { type: 'boolean' },
      'no-app': { type: 'boolean' },
      'no-design-check': { type: 'boolean' },
      'app-domain': { type: 'string', multiple: true },
      'no-app-on-create': { type: 'boolean' },
      'app-display': { type: 'string' },
      folder: { type: 'string' },
      live: { type: 'boolean' },
      port: { type: 'string' },
      'allow-origin': { type: 'string', multiple: true },
      http: { type: 'string' },
      'allow-host': { type: 'string', multiple: true },
      claude: { type: 'boolean' },
      codex: { type: 'boolean' },
      force: { type: 'boolean' },
      'no-update-check': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (positionals[0] === 'install-skill') {
    const code = await installSkillCommand(
      {
        ...(values.dir ? { dir: values.dir } : {}),
        claude: Boolean(values.claude),
        codex: Boolean(values.codex),
        project: Boolean(values.project),
        force: Boolean(values.force),
      },
      (line) => process.stdout.write(`${line}\n`),
    )
    process.exit(code)
  }
  if (values.studio) {
    values.project = true
    values.live = true
  }
  const modes = [values.dir, values.project, values.live && !values.project].filter(Boolean).length
  if (values.help || modes !== 1 || (values.dir && values.live)) {
    process.stderr.write(HELP)
    process.exit(values.help ? 0 : 1)
  }

  const appFlags = values['app-domain'] || values['app-display'] || values['no-app-on-create']
  if (appFlags && !values.project) {
    log('The app (--app-domain, --app-display, --no-app-on-create) needs --project or --studio.')
    process.exit(1)
  }
  const display = values['app-display'] ?? 'fullscreen'
  if (display !== 'fullscreen' && display !== 'inline') {
    log(`--app-display takes fullscreen or inline, not "${display}".`)
    process.exit(1)
  }
  const appDomains = (values['app-domain'] ?? []).map((domain) => {
    const origin = URL.canParse(domain) ? new URL(domain).origin : 'null'
    if (!origin.startsWith('https://')) {
      log(`--app-domain takes an https origin, such as https://cdn.example.com, not "${domain}".`)
      process.exit(1)
    }
    return origin
  })

  const version = packageVersion()
  const steps = updateSteps(fileURLToPath(import.meta.url))
  const update =
    steps && !values['no-update-check'] && !process.env.NO_UPDATE_NOTIFIER && !process.env.CI
      ? createUpdateCheck({ current: version, steps })
      : undefined
  update?.start()
  // The agent hears of a version once while this server runs.
  let told: string | undefined
  const notice = () => {
    const found = update?.notice()
    if (!found || found.latest === told) return undefined
    told = found.latest
    return updateText(found)
  }

  // Share, in the Studio. Nothing goes to the service before the person signs in there.
  const reviewUrl = reviewServiceUrl({ http: values.http !== undefined })
  const review = reviewUrl ? createReviewLinks({ url: reviewUrl }) : undefined

  // What the design check found, for the Studio to show.
  const designFindings = new DesignFindings()
  let project: ToolProject | undefined
  let app: CanvasAppOptions | undefined
  let live: LiveHub | undefined
  let projectKey: string | undefined
  let hooks: CanvasMcpOptions['hooks']
  // The agent's activity for the Studio app without a live hub: its View reads it (`activity`).
  let appActivity: ActivityHub | undefined
  let appCapture: NonNullable<CanvasMcpOptions['hooks']>['capture']
  if (values.live) {
    const port = values.port ? Number(values.port) : DEFAULT_LIVE_PORT
    const hubOptions = {
      ...(values['allow-origin'] ? { allowedOrigins: values['allow-origin'] } : {}),
      log,
    }
    try {
      live = await startLiveHub({ port, ...hubOptions })
    } catch (error) {
      // The Studio asks its server for the hub's port, so with --studio and no --port any free port
      // works. Desktop chat apps start two copies of a server (chat and code sessions).
      if (!values.studio || values.port || (error as NodeJS.ErrnoException).code !== 'EADDRINUSE') {
        throw error
      }
      live = await startLiveHub({ port: 0, ...hubOptions })
      log(`Port ${port} is in use (another canvas4agents-mcp?): using ${live.port}`)
    }
    log(`Live: waiting for the editor on ws://localhost:${live.port}`)
  }
  if (values.project) {
    const { directory, fallback } = projectFolder(positionals[0])
    if (fallback) {
      log(`The current folder (${process.cwd()}) cannot hold a project: using ${directory}`)
    }
    const workspace = new Workspace(values.folder ? { folder: values.folder } : {})
    const opened = workspace.open(directory)
    await opened.sync(0)
    // canvas_export writes outside the project, where the person asked, only for a client on this
    // machine (stdio).
    project = toolProject(opened, values.http ? { writeFileAt: false } : {})
    projectKey = opened.key
    log(`Serving the canvas files in ${opened.root}`)
    if (!values['no-app']) {
      if (!live) appActivity = new ActivityHub()
      // canvas_capture through the Studio in the chat (it draws the artboard and sends it back).
      const captures = new CaptureQueue()
      const key = opened.key
      // The Studio in the chat whenever it is shown, whatever the host's display mode; a browser
      // Studio on the live hub only when no Studio in the chat was seen lately.
      appCapture = (file, id, options) =>
        captureThroughChat(
          captures,
          key,
          { file: file.slug, id, ...options },
          Boolean(live?.connected),
        )
      app = {
        backend: createStudioBackend({
          workspace,
          activity: live?.activity ?? (appActivity as ActivityHub),
          captures,
          designFindings,
          ...(review ? { review } : {}),
          ...(update ? { update } : {}),
          // Open, Reveal and the save dialog of "Save as…" run on this machine: only when the
          // client is on it too (stdio). Over HTTP, "Save as…" saves in the project.
          openExports: !values.http,
          saveDialog: !values.http,
          moveCanvas: !values.http,
        }),
        projectKey: opened.key,
        projectDirectory: opened.directory,
        html: () => readFile(STUDIO_MCP_APP_HTML, 'utf8'),
        onClient: ({ name, version, declaresApps }) =>
          log(
            `Client ${name ?? '?'} ${version ?? ''}: ${declaresApps ? 'declares' : 'does not declare'} MCP Apps (the Studio app is offered either way)`,
          ),
        onCreate: !values['no-app-on-create'],
        domains: appDomains,
        preferredDisplayMode: display,
      }
    }
    if (values.studio) {
      const studio = await startStudioServer({
        workspace,
        ...(values['studio-port'] ? { port: Number(values['studio-port']) } : {}),
        hubPort: () => live?.port,
        designFindings,
        ...(live ? { activity: live.activity } : {}),
        ...(review ? { review } : {}),
        ...(update ? { update } : {}),
        // The server runs on the person's machine: the Export menu's Open and Reveal work here,
        // and its "Save as…" shows this machine's save dialog when the page has no picker.
        openExports: true,
        saveDialog: true,
        onError: (error, request) =>
          log(`Studio: ${request.method} ${request.url} failed: ${String(error)}`),
      })
      log(`Studio: ${studioUrl(studio.url, opened.key)}`)
      const urlOf = (file?: string) => studioUrl(studio.url, opened.key, file)
      const openOnce = editorOpener({
        connected: () => live?.connected ?? false,
        open: async (url) => {
          const opened = await openBrowser(url)
          log(opened ? `Opened the Studio: ${url}` : `Could not open a browser; open ${url}`)
          return opened
        },
      })
      hooks = {
        editorUrl: (file) => urlOf(file.slug),
        ...(values['no-open']
          ? {}
          : { openEditor: async (file) => void (await openOnce(urlOf(file.slug))) }),
      }
    }
  } else if (values.dir) {
    const directory = resolve(values.dir)
    const store = createDirectoryStore(directory)
    project = storeProject(store, {
      name: basename(directory) || 'Main',
      location: directory,
      create: async (inputs) => {
        const made = []
        for (const input of inputs) {
          const document = await store.create(input.name, input.html)
          made.push({ id: document.id, name: document.name ?? document.id })
        }
        return made
      },
      writeFile: (path, data, options) => writeProjectFile(directory, path, data, options),
      // Where the person asked (canvas_export's absolute or ~ path); over HTTP, the project only.
      ...(values.http ? {} : { writeFileAt }),
    })
    log(`Serving the HTML files in ${directory}`)
  }

  const create = () =>
    createCanvasMcpServer({
      ...(project ? { project } : {}),
      ...(live ? { live } : {}),
      ...(appActivity ? { activity: appActivity } : {}),
      ...(projectKey ? { projectKey } : {}),
      hooks: { ...hooks, designFindings, ...(appCapture ? { capture: appCapture } : {}) },
      ...(app ? { app } : {}),
      tools: {
        ...(values.studio ? { editorName: 'the Studio' } : {}),
        ...(values['no-design-check'] ? { builtInCheck: false } : {}),
      },
      notice,
      version,
    })

  if (values.http) {
    const port = Number(values.http)
    const hosts = [`127.0.0.1:${port}`, `localhost:${port}`, ...(values['allow-host'] ?? [])]
    const http = createServer(async (request, response) => {
      if (!request.url?.startsWith('/mcp')) {
        response.writeHead(404).end()
        return
      }
      // Stateless: one server and transport per request.
      const server = create()
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableDnsRebindingProtection: true,
        allowedHosts: hosts,
      })
      response.on('close', () => {
        void transport.close()
        void server.close()
      })
      try {
        await server.connect(transport)
        await transport.handleRequest(request, response)
      } catch (error) {
        log(`HTTP request failed: ${error instanceof Error ? error.message : String(error)}`)
        if (!response.headersSent) response.writeHead(500).end()
      }
    })
    http.listen(port, '127.0.0.1', () => {
      log(`MCP over HTTP at http://127.0.0.1:${port}/mcp`)
      for (const host of values['allow-host'] ?? []) log(`Also answering requests for ${host}`)
    })
  } else {
    await create().connect(new StdioServerTransport())
  }

  const stop = async () => {
    await live?.close()
    process.exit(0)
  }
  process.on('SIGINT', () => void stop())
  process.on('SIGTERM', () => void stop())
  if (!values.http) process.stdin.on('close', () => void stop())
}

// A promise nobody waited for that fails (in a host's route, a library) is logged: it must not
// stop the server the agent is talking to, which Node does by default.
process.on('unhandledRejection', (error: unknown) => {
  log(`Unhandled error: ${error instanceof Error ? error.message : String(error)}`)
})

main().catch((error: unknown) => {
  log(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
