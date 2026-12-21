// The Studio as an MCP App View. Inline (a card in the chat) it is a piece of the canvas
// (canvas-card.tsx) that opens the Studio; in full screen (Claude's side panel, a host's full view) it is the
// Studio, on `canvas_studio` through the host. The build (vite.config.ts) inlines all of it into
// one HTML file, as hosts serve the View from a sandbox that loads nothing else.
//
// The View is a page zoom shell (page-zoom-shell.ts): the document the host loads holds the View
// in a `srcdoc` frame of the same HTML and relays the App's messages; a host that zooms the whole
// page (Cmd/Ctrl + =, a pinch) then zooms the canvas instead. At 100% the shell changes nothing.
import 'canvas4agents/react/styles.css'
import '../src/styles.css'
import './view.css'
import { App, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-with-deps'
import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { CanvasCard, type CardTarget } from '../src/ui/canvas-card.js'
import { mcpStudioApi } from '../src/ui/mcp-api.js'
import { type McpHostAdapter, mcpHostAdapter } from '../src/ui/mcp-host.js'
import { onPageZoomChange, pageZoomNow, startPageZoomInput } from '../src/ui/page-zoom-input.js'
import { isPageZoomFrame, pageZoomSrcdoc, startPageZoomShell } from '../src/ui/page-zoom-shell.js'
import { StudioApp } from '../src/ui/studio-app.js'
import { viewLayout } from '../src/ui/view-layout.js'

declare const __STUDIO_VERSION__: string

type Shown = { project?: string; file?: string }

const AGENT = 'Agent'

// Made in the document that shows the View (not in the shell).
let app: App

/**
 * Whether this page shows `blob:` images (the artboards' stills). Some hosts' policies block
 * them; the artboards then stay live.
 */
function blobImagesLoad(): Promise<boolean> {
  return new Promise((resolve) => {
    // A 1×1 transparent GIF.
    const bytes = Uint8Array.from(
      atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'),
      (char) => char.charCodeAt(0),
    )
    let url = ''
    try {
      url = URL.createObjectURL(new Blob([bytes], { type: 'image/gif' }))
    } catch {
      resolve(false)
      return
    }
    const image = new Image()
    const done = (ok: boolean) => {
      clearTimeout(timer)
      URL.revokeObjectURL(url)
      resolve(ok)
    }
    const timer = setTimeout(() => done(false), 2000)
    image.onload = () => done(true)
    image.onerror = () => done(false)
    image.src = url
  })
}

/**
 * The project of the server that served this View (`<meta name="canvas4agents-project">`, which
 * `@canvas4agents/mcp` writes into the HTML): what it shows when no tool result names one, so a
 * View never falls back on whatever project another server would answer.
 */
function servedProject(): string | undefined {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="canvas4agents-project"]')
  const key = meta?.content
  return key && /^[0-9a-f]{12}$/.test(key) ? key : undefined
}

function shownOf(content: unknown): Shown {
  const value = content as { project?: unknown; file?: { slug?: unknown } } | undefined
  return {
    ...(typeof value?.project === 'string' ? { project: value.project } : {}),
    ...(typeof value?.file?.slug === 'string' ? { file: value.file.slug } : {}),
  }
}

function applyTheme(context: McpUiHostContext | undefined) {
  const light = context?.theme === 'light'
  document.documentElement.classList.toggle('c4a-dark', !light)
  document.documentElement.classList.toggle('c4a-light', light)
}

function View({
  first,
  initial,
  stills,
}: {
  /** What a tool result that came before React showed. */
  first: Shown
  initial: McpUiHostContext | undefined
  stills: boolean
}) {
  const [context, setContext] = useState(initial)
  const [shown, setShown] = useState<Shown>(first)
  const [error, setError] = useState<string>()
  const [zoom, setZoom] = useState(pageZoomNow)
  useEffect(() => onPageZoomChange(setZoom), [])
  const api = useMemo(() => mcpStudioApi(app), [])
  const host = useMemo<McpHostAdapter>(() => {
    // The name the host gave in its handshake (`hostInfo`), if any: the adapter says "the chat"
    // without one.
    const hostName = app.getHostVersion()?.name
    return mcpHostAdapter(app, {
      agentName: AGENT,
      ...(hostName ? { hostName } : {}),
      onError: (what, cause) => console.warn(`[canvas4agents] ${what}:`, cause),
    })
  }, [])
  useEffect(() => () => host.dispose(), [host])

  useEffect(() => {
    app.onhostcontextchanged = (changed) => {
      setContext((current) => {
        const next = { ...current, ...changed }
        applyTheme(next)
        return next
      })
    }
    app.ontoolresult = (result) => {
      const next = shownOf(result.structuredContent)
      if (next.project) setShown(next)
    }
  }, [])

  const layout = viewLayout(context, zoom)
  const insets = context?.safeAreaInsets
  const padding = insets
    ? `${insets.top}px ${insets.right}px ${insets.bottom}px ${insets.left}px`
    : undefined

  // What the card's click opens: the Studio on that file, and on that artboard.
  const [target, setTarget] = useState<CardTarget>()
  const open = (next: CardTarget) => {
    setTarget(next)
    setError(undefined)
    // Hosts grant full screen only right after a click: this runs in the click.
    app
      .requestDisplayMode({ mode: 'fullscreen' })
      .then((answer) => {
        if (answer.mode !== 'fullscreen') setError('The chat kept the Studio in the conversation.')
      })
      .catch((cause: unknown) => setError(`No full screen: ${String(cause)}`))
  }

  if (layout.kind === 'card') {
    return (
      <div className="view-inline" style={{ padding }}>
        <CanvasCard
          api={api}
          onOpen={open}
          {...(error ? { error } : {})}
          {...(shown.project ? { project: shown.project } : {})}
          {...(shown.file ? { file: shown.file } : {})}
        />
      </div>
    )
  }
  return (
    <div className="view-studio" style={{ height: layout.height, padding }}>
      <StudioApp
        agentName={AGENT}
        api={api}
        host={host}
        key={`${shown.project ?? ''}/${target?.file || shown.file || ''}`}
        // The server has one project: the View never lists or switches projects.
        lockProject
        stills={stills}
        syncAddress={false}
        {...(shown.project ? { project: shown.project } : {})}
        {...(target?.file || shown.file ? { file: target?.file || shown.file } : {})}
        {...(target?.artboard ? { artboard: target.artboard } : {})}
      />
    </div>
  )
}

async function start() {
  const root = document.getElementById('root')
  if (!root) throw new Error('Missing #root')
  app = new App(
    { name: 'canvas4agents Studio', version: __STUDIO_VERSION__ },
    { availableDisplayModes: ['inline', 'fullscreen'] },
  )
  // Before connecting: the host sends the tool's result right after the handshake.
  let first: Shown = {}
  app.ontoolresult = (result) => {
    first = shownOf(result.structuredContent)
  }
  const [stills] = await Promise.all([blobImagesLoad(), app.connect()])
  const served = servedProject()
  if (!first.project && served) first = { ...first, project: served }
  const context = app.getHostContext()
  applyTheme(context)
  const view = createRoot(root)
  view.render(
    <StrictMode>
      <View first={first} initial={context} stills={stills} />
    </StrictMode>,
  )
}

function startView() {
  start().catch((cause: unknown) => {
    const root = document.getElementById('root')
    if (root) root.textContent = `The Studio could not connect to the chat: ${String(cause)}`
  })
}

if (window.parent !== window && !isPageZoomFrame()) {
  startPageZoomShell({
    // Before anything changes the document: the frame gets it as the host gave it.
    srcdoc: pageZoomSrcdoc(),
    relay: true,
    // A host policy that keeps the frame from running: the View runs here, without the shell.
    onFail: startView,
  })
} else {
  startPageZoomInput()
  startView()
}
