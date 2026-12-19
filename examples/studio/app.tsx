import { memoryStudioApi, type StudioApi, StudioApp, type StudioView } from '@canvas4agents/studio'
import type { CanvasFont, CanvasLocale } from 'canvas4agents/react'
import { useMemo, useState } from 'react'
import { ConnectDialog } from '../react/connect-dialog.js'
import { PasteDialog } from '../react/paste-dialog.js'
import { SAMPLE_ARTBOARDS } from '../react/samples.js'

const FONTS: CanvasFont[] = [
  { family: 'system-ui', fallback: 'sans-serif' },
  { family: 'Georgia', fallback: 'serif' },
  { family: 'Helvetica Neue', fallback: 'sans-serif' },
  {
    family: 'Inter',
    fallback: 'sans-serif',
    href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap',
  },
]

const LIVE_URL = 'ws://localhost:4747'
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
/** Localhost pages may connect without --allow-origin; any other origin must be allowed. */
const LOCAL_PAGE = LOCAL_HOSTS.has(location.hostname)

const AGENT_LABELS = {
  off: 'Connect agent',
  connecting: 'Agent: waiting…',
  connected: 'Agent connected',
  closed: 'Agent disconnected',
} as const

/** A stand-in for your media library: a random photo. */
async function pickImage() {
  return `https://picsum.photos/seed/${Math.random().toString(36).slice(2, 8)}/960/640`
}

const proposal = (accent: string, title: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  body { margin: 0; padding: 64px 48px; font-family: system-ui, sans-serif; background: #fafafa; }
  h1 { margin: 0 0 12px; font-size: 40px; }
  p { margin: 0 0 24px; color: #52525b; font-size: 18px; }
  a { display: inline-block; padding: 12px 24px; border-radius: 999px; background: ${accent}; color: #fff; text-decoration: none; font-weight: 600; }
</style>
</head>
<body>
  <h1>${title}</h1>
  <p>Fresh coffee, roasted every morning and delivered before you wake up.</p>
  <a href="#">Start a subscription</a>
</body>
</html>
`

/** The demo project, kept in the page: edits, files, comments and "Keep this" last until a reload. */
export function demoApi(): StudioApi {
  return memoryStudioApi({
    projects: [
      {
        name: 'Demo',
        files: [
          {
            name: 'Main',
            artboards: SAMPLE_ARTBOARDS.map(({ id, name, html, width }) => ({
              id,
              name,
              html,
              ...(width ? { width } : {}),
            })),
          },
          {
            name: 'Proposals',
            artboards: [
              {
                id: 'hero-a',
                name: 'Proposal A',
                group: 'Hero',
                html: proposal('#7c2d12', 'Wake up to better coffee'),
              },
              {
                id: 'hero-b',
                name: 'Proposal B',
                group: 'Hero',
                html: proposal('#2563eb', 'Coffee, on your schedule'),
              },
            ],
          },
        ],
      },
    ],
  })
}

/** The online demo: the Studio on a project in memory, with paste and an agent over MCP. */
export function App() {
  const api = useMemo(demoApi, [])
  const [locale, setLocale] = useState<CanvasLocale>('en')
  // `?live=1` connects to `canvas4agents-mcp --live` on load; the header button turns it on.
  const [live, setLive] = useState(() => new URLSearchParams(location.search).has('live'))
  const [view, setView] = useState<StudioView>()
  const [pasting, setPasting] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const [notice, setNotice] = useState<string>()
  const agent = view?.agent ?? 'off'
  const canvasHost = useMemo(() => ({ fonts: FONTS, pickImage }), [])

  const addArtboard = async (name: string, html: string) => {
    setPasting(false)
    if (!view) return
    try {
      await api.createArtboard(view.file.key, { name, html })
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : String(cause))
    }
  }

  return (
    <div className="demo">
      <header className="demo-header">
        <strong>canvas4agents</strong>
        <span className="demo-hint">
          Click to select · double-click to edit text · P to sketch · Space to pan · ⌘/Ctrl + wheel
          to zoom
        </span>
        <span className="demo-spacer" />
        <button className="demo-primary" onClick={() => setPasting(true)} type="button">
          Paste HTML
        </button>
        <button
          aria-pressed={live}
          className="demo-agent"
          data-status={agent}
          onClick={() => {
            setLive(true)
            setConnecting(true)
          }}
          title="Connect Claude, Codex, Cursor, ChatGPT or any MCP client"
          type="button"
        >
          {AGENT_LABELS[agent]}
        </button>
        <select
          aria-label="Language"
          onChange={(event) => setLocale(event.target.value as CanvasLocale)}
          value={locale}
        >
          <option value="en">English</option>
          <option value="pt">Português</option>
          <option value="es">Español</option>
        </select>
      </header>
      {live && agent !== 'connected' && !connecting ? (
        <div className="demo-banner">
          <span>{view?.agentError ?? `Waiting for your agent on ${LIVE_URL}.`}</span>
          <button onClick={() => setConnecting(true)} type="button">
            Setup instructions
          </button>
          <button onClick={() => setLive(false)} type="button">
            Stop
          </button>
        </div>
      ) : null}
      {notice ? (
        <div className="demo-banner">
          <span>{notice}</span>
          <button onClick={() => setNotice(undefined)} type="button">
            Close
          </button>
        </div>
      ) : null}
      <main className="demo-main">
        <StudioApp
          api={api}
          canvasHost={canvasHost}
          locale={locale}
          onViewChange={setView}
          pollInterval={500}
          {...(live ? { liveUrl: LIVE_URL } : {})}
        />
      </main>
      <PasteDialog
        onAdd={(name, html) => void addArtboard(name, html)}
        onClose={() => setPasting(false)}
        open={pasting}
      />
      <ConnectDialog
        local={LOCAL_PAGE}
        onClose={() => setConnecting(false)}
        open={connecting}
        origin={location.origin}
        status={agent}
      />
    </div>
  )
}
