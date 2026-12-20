// The Studio as an MCP App View. Inline (a card in the chat) it is a preview of the file with an
// "Open the Studio" button; in full screen (Claude's side panel, a host's full view) it is the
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
import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { StudioApi, StudioProject } from '../src/api.js'
import { mcpStudioApi } from '../src/ui/mcp-api.js'
import { type McpHostAdapter, mcpHostAdapter } from '../src/ui/mcp-host.js'
import { startPageZoomInput } from '../src/ui/page-zoom-input.js'
import { isPageZoomFrame, pageZoomSrcdoc, startPageZoomShell } from '../src/ui/page-zoom-shell.js'
import { StudioApp } from '../src/ui/studio-app.js'

declare const __STUDIO_VERSION__: string

type Shown = { project?: string; file?: string }

const AGENT = 'Agent'
/** Thumbnails on the inline card. */
const PREVIEWS = 4
/** A height cap above this is no cap (Claude's panel says 5000): the View fills its frame. */
const REAL_HEIGHT_LIMIT = 2000
/** The Studio's height inline, in a host without full screen. */
const INLINE_STUDIO_HEIGHT = 640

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

/** The frame's height for the Studio: the host's, else the whole frame. */
function studioHeight(context: McpUiHostContext | undefined): string {
  const box = context?.containerDimensions as { height?: number; maxHeight?: number } | undefined
  if (box?.height) return `${box.height}px`
  if (box?.maxHeight && box.maxHeight < REAL_HEIGHT_LIMIT) return `${box.maxHeight}px`
  return '100vh'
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
  const api = useMemo(() => mcpStudioApi(app), [])
  const host = useMemo<McpHostAdapter>(
    () =>
      mcpHostAdapter(app, {
        agentName: AGENT,
        hostName: app.getHostVersion()?.name || 'the chat',
        onError: (what, cause) => console.warn(`[canvas4agents] ${what}:`, cause),
      }),
    [],
  )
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

  const mode = context?.displayMode ?? 'inline'
  const modes = context?.availableDisplayModes ?? []
  const insets = context?.safeAreaInsets
  const padding = insets
    ? `${insets.top}px ${insets.right}px ${insets.bottom}px ${insets.left}px`
    : undefined

  const open = () => {
    // Hosts grant full screen only right after a click: this runs in the click.
    app
      .requestDisplayMode({ mode: 'fullscreen' })
      .then((answer) => {
        if (answer.mode !== 'fullscreen') setError('The chat kept the Studio in the conversation.')
      })
      .catch((cause: unknown) => setError(`No full screen: ${String(cause)}`))
  }

  if (mode !== 'fullscreen' && modes.includes('fullscreen')) {
    return (
      <div className="view-inline" style={{ padding }}>
        <PreviewCard api={api} error={error} onOpen={open} shown={shown} />
      </div>
    )
  }
  return (
    <div
      className="view-studio"
      style={{
        height: mode === 'fullscreen' ? studioHeight(context) : `${INLINE_STUDIO_HEIGHT}px`,
        padding,
      }}
    >
      <StudioApp
        agentName={AGENT}
        api={api}
        host={host}
        key={`${shown.project ?? ''}/${shown.file ?? ''}`}
        // The server has one project: the View never lists or switches projects.
        lockProject
        stills={stills}
        syncAddress={false}
        {...(shown.project ? { project: shown.project } : {})}
        {...(shown.file ? { file: shown.file } : {})}
      />
    </div>
  )
}

/** The inline card: the file, a few of its artboards, and the button that opens the Studio. */
function PreviewCard({
  api,
  shown,
  error,
  onOpen,
}: {
  api: StudioApi
  shown: Shown
  error: string | undefined
  onOpen: () => void
}) {
  const [project, setProject] = useState<StudioProject | null>()
  const [pages, setPages] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState<string>()

  useEffect(() => {
    let live = true
    const read = async () => {
      try {
        const state = await api.state(shown.project ?? null, shown.file ?? null)
        if (!live) return
        const found =
          state.projects.find((entry) => entry.key === shown.project) ?? state.projects[0] ?? null
        setProject(found)
        setFailed(undefined)
        for (const artboard of found?.artboards.slice(0, PREVIEWS) ?? []) {
          const page = await api.readArtboard(found?.file.key ?? '', artboard.id)
          if (!live) return
          if (page) setPages((current) => ({ ...current, [artboard.id]: page.html }))
        }
      } catch (cause) {
        if (live) setFailed(cause instanceof Error ? cause.message : String(cause))
      }
    }
    void read()
    // The agent may still be writing: read the file again now and then.
    const timer = setInterval(() => void read(), 5000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [api, shown.project, shown.file])

  const artboards = project?.artboards ?? []
  return (
    <section className="c4a-root view-card">
      <header className="view-card-head">
        <div>
          <strong>{project ? project.file.name : 'canvas4agents Studio'}</strong>
          <span className="view-card-meta">
            {project
              ? `${project.name} · ${artboards.length} artboard${artboards.length === 1 ? '' : 's'}`
              : failed
                ? `Could not read the project: ${failed}`
                : project === null
                  ? 'No artboards yet'
                  : 'Reading the project…'}
          </span>
        </div>
        <button className="view-open" onClick={onOpen} type="button">
          Open the Studio
        </button>
      </header>
      {artboards.length ? (
        <ul className="view-thumbs">
          {artboards.slice(0, PREVIEWS).map((artboard) => (
            <li key={artboard.id}>
              <Thumb html={pages[artboard.id]} title={artboard.name} width={artboard.width} />
              <span>{artboard.name}</span>
            </li>
          ))}
          {artboards.length > PREVIEWS ? (
            <li className="view-more">+{artboards.length - PREVIEWS}</li>
          ) : null}
        </ul>
      ) : null}
      {error ? <p className="view-error">{error}</p> : null}
    </section>
  )
}

/** A page drawn at its width and scaled down to the card: a picture, not a page to use. */
function Thumb({ html, title, width = 1280 }: { html?: string; title: string; width?: number }) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(() => setScale(element.clientWidth / width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [width])
  return (
    <div className="view-thumb" inert ref={box}>
      {html !== undefined && scale ? (
        <iframe
          // Scripts run as on the canvas (an opaque origin): many pages need them to draw.
          sandbox="allow-scripts"
          srcDoc={html}
          style={{ width, transform: `scale(${scale})` }}
          tabIndex={-1}
          title={title}
        />
      ) : null}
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
