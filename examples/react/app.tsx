import {
  AgentPresenceLayer,
  ArtboardCanvas,
  type CanvasArtboard,
  type CanvasComment,
  type CanvasFont,
  CanvasHostProvider,
  type CanvasLocale,
  CommentsPanel,
  createCanvasCopy,
  Inspector,
  LayersPanel,
  PrototypeView,
  SidePanel,
  useAgentSession,
  useCanvasEditor,
  useLocalComments,
} from 'canvas4agents/react'
import {
  InsertButton,
  InsertPanel,
  LIBRARY_INSERTABLES,
  useInsertPanel,
} from 'canvas4agents/react/library'
import { useCallback, useMemo, useState } from 'react'
import { ConnectDialog } from './connect-dialog.js'
import { PasteDialog } from './paste-dialog.js'
import { SAMPLE_ARTBOARDS } from './samples.js'

const FONTS: CanvasFont[] = [
  { family: 'system-ui', fallback: 'sans-serif' },
  { family: 'Georgia', fallback: 'serif' },
  { family: 'Helvetica Neue', fallback: 'sans-serif' },
  {
    family: 'Inter',
    fallback: 'sans-serif',
    href: 'https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap',
  },
  {
    family: 'Playfair Display',
    fallback: 'serif',
    href: 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&display=swap',
  },
]

const ASSISTANT = { name: 'Agent' }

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

function download(name: string, html: string) {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `${name.toLowerCase().replace(/\s+/g, '-')}.html`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function App() {
  const [locale, setLocale] = useState<CanvasLocale>('en')
  const copy = useMemo(() => createCanvasCopy(locale, { assistantName: ASSISTANT.name }), [locale])
  const [artboards, setArtboards] = useState<CanvasArtboard[]>(SAMPLE_ARTBOARDS)
  const comments = useLocalComments({ authorName: 'You' })
  const { replyAsAssistant } = comments
  // A real app sends the comment to its agent; here the "agent" answers after a moment.
  const askAssistant = useCallback(
    (comment: CanvasComment, message: string) => {
      setTimeout(
        () => replyAsAssistant(comment.id, `Got it: “${message}”. I will change that element.`),
        1200,
      )
    },
    [replyAsAssistant],
  )
  const onChange = useCallback((artboardId: string, html: string) => {
    setArtboards((current) =>
      current.map((artboard) => (artboard.id === artboardId ? { ...artboard, html } : artboard)),
    )
  }, [])
  // The Insert panel (I, or the toolbar's Components button) with the 45-component library.
  const insertPanel = useInsertPanel()
  const editor = useCanvasEditor({
    artboards,
    copy,
    insertables: LIBRARY_INSERTABLES,
    keyHandlers: [insertPanel.keyHandler],
    onChange,
    comments,
    onAskAssistant: askAssistant,
    currentUserName: 'You',
  })
  // `?live=1` connects to `canvas4agents-mcp --live` on load; the header button toggles it.
  const [live, setLive] = useState(() => new URLSearchParams(location.search).has('live'))
  const agent = useAgentSession({ editor, comments, enabled: live })
  const [panel, setPanel] = useState<'settings' | 'comments' | null>(null)
  const [propertiesRequest, setPropertiesRequest] = useState(0)
  const [preview, setPreview] = useState<string>()
  const [pasting, setPasting] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const active = editor.activeArtboardId
  const activeArtboard = artboards.find((artboard) => artboard.id === active)
  const previewArtboard = artboards.find((artboard) => artboard.id === preview)

  const addArtboard = (name: string, html: string) => {
    const id = `pasted-${Date.now().toString(36)}`
    setArtboards((current) => [...current, { id, name, html }])
    setPasting(false)
    requestAnimationFrame(() => editor.selectArtboard(id))
  }

  const connectAgent = () => {
    setLive(true)
    setConnecting(true)
  }

  const exportActive = async () => {
    if (!activeArtboard) return
    download(activeArtboard.name, await editor.settle(activeArtboard.id))
  }

  return (
    <CanvasHostProvider assistant={ASSISTANT} fonts={FONTS} pickImage={pickImage}>
      <div className="demo">
        <header className="demo-header">
          <strong>canvas4agents</strong>
          <span className="demo-hint">
            Click to select · double-click to edit text · Space to pan · ⌘/Ctrl + wheel to zoom
          </span>
          <span className="demo-spacer" />
          <button className="demo-primary" onClick={() => setPasting(true)} type="button">
            Paste HTML
          </button>
          <button
            aria-pressed={live}
            className="demo-agent"
            data-status={agent.status}
            onClick={connectAgent}
            title="Connect Claude, OpenCode, Codex, Cursor, ChatGPT or any MCP client"
            type="button"
          >
            {AGENT_LABELS[agent.status]}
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
          <button disabled={!activeArtboard} onClick={() => void exportActive()} type="button">
            Export HTML{activeArtboard ? ` · ${activeArtboard.name}` : ''}
          </button>
        </header>
        {live && agent.status !== 'connected' && !connecting ? (
          <div className="demo-banner">
            <span>{agent.error ?? 'Waiting for your agent on ws://localhost:4747.'}</span>
            <button onClick={() => setConnecting(true)} type="button">
              Setup instructions
            </button>
            <button onClick={() => setLive(false)} type="button">
              Stop
            </button>
          </div>
        ) : null}
        <main className="demo-main">
          <ArtboardCanvas
            background="dots"
            canvasId="demo"
            commentsPanelOpen={panel === 'comments'}
            editor={editor}
            onOpenProperties={() => {
              setPanel('settings')
              setPropertiesRequest((count) => count + 1)
            }}
            onOpenSettings={(artboardId) => {
              editor.selectArtboard(artboardId)
              setPanel((current) => (current === 'settings' ? null : 'settings'))
            }}
            onPlay={setPreview}
            toolbarExtras={<InsertButton editor={editor} state={insertPanel} />}
            onToggleCommentsPanel={() =>
              setPanel((current) => (current === 'comments' ? null : 'comments'))
            }
            settingsOpen={panel === 'settings'}
          />
          <InsertPanel editor={editor} state={insertPanel} />
          {live ? <AgentPresenceLayer activity={agent.activity} editor={editor} /> : null}
          {panel === 'settings' ? (
            <SidePanel label={copy.panel}>
              <Inspector
                editor={editor}
                layers={
                  <LayersPanel
                    artboardName={activeArtboard?.name}
                    copy={copy}
                    editable={editor.editable}
                    onHighlight={(nodeId) => {
                      if (active) void editor.run(active, { type: 'highlight', nodeId })
                    }}
                    onMove={(nodeId, targetId, position) => {
                      if (active)
                        void editor.edit(active, { type: 'move', nodeId, targetId, position })
                    }}
                    onSelect={(nodeId) => {
                      if (active) void editor.selectNode(active, nodeId)
                    }}
                    onToggleHidden={(nodeId, hidden) => {
                      if (active) void editor.edit(active, { type: 'setHidden', nodeId, hidden })
                    }}
                    selectedId={
                      editor.selection?.artboardId === active
                        ? editor.selection?.node.nodeId
                        : undefined
                    }
                    selectedPath={
                      editor.selection?.node.ancestors
                        .map((ancestor) => ancestor.nodeId)
                        .filter(Boolean) ?? []
                    }
                    tree={active ? editor.trees[active] : undefined}
                  />
                }
                onClose={() => setPanel(null)}
                propertiesRequest={propertiesRequest}
              />
            </SidePanel>
          ) : null}
          {panel === 'comments' ? (
            <CommentsPanel
              comments={comments.comments}
              copy={copy.comments}
              onClose={() => setPanel(null)}
              onDelete={editor.removeComment}
              onOpen={editor.openCommentThread}
              onResolve={editor.resolveComment}
            />
          ) : null}
          {previewArtboard ? (
            <PrototypeView
              copy={copy}
              html={editor.htmlOf(previewArtboard.id)}
              initialViewport={editor.viewport}
              name={previewArtboard.name}
              onClose={() => setPreview(undefined)}
            />
          ) : null}
        </main>
        <PasteDialog onAdd={addArtboard} onClose={() => setPasting(false)} open={pasting} />
        <ConnectDialog
          local={LOCAL_PAGE}
          onClose={() => setConnecting(false)}
          open={connecting}
          origin={location.origin}
          status={agent.status}
        />
      </div>
    </CanvasHostProvider>
  )
}
