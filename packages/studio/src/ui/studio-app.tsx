import {
  type ActivityState,
  type ArrangeMove,
  type ContextItem,
  EMPTY_ACTIVITY,
  type LayoutItem,
  layoutRows,
  PLATFORM_NAMES,
  restoreMoves,
} from 'canvas4agents/agent'
import { type DesignFinding, findingGroupLines } from 'canvas4agents/agent/findings'
import { exportArtboards, exportedFileName } from 'canvas4agents/export'
import {
  AgentPresenceLayer,
  type AgentSession,
  ArtboardCanvas,
  awaitingAssistant,
  type BubbleMenuItem,
  type CanvasComment,
  type CanvasEditor,
  type CanvasHost,
  CanvasHostProvider,
  type CanvasLocale,
  type CanvasPrompt,
  CheckIcon,
  CommentIcon,
  CommentsPanel,
  captureArtboardPage,
  createCanvasCopy,
  editorExportTarget,
  FitIcon,
  hasMotion,
  Inspector,
  KeepProposalButton,
  LayersPanel,
  MenuItem,
  MenuSeparator,
  MinusIcon,
  PlayIcon,
  PlayMotionButton,
  PlusIcon,
  type PreviewSizes,
  PrototypeView,
  RedoIcon,
  SidePanel,
  SlidersIcon,
  SparkIcon,
  type StillStore,
  UndoIcon,
  UploadIcon,
  useAgentSession,
  useCanvasEditor,
  useKeepProposal,
  useLocalComments,
  usePopover,
  viewHeight,
} from 'canvas4agents/react'
import {
  InsertButton,
  InsertPanel,
  LIBRARY_INSERTABLES,
  PROJECT_GROUP,
  projectInsertables,
  useInsertPanel,
} from 'canvas4agents/react/library'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react'
import type {
  StudioApi,
  StudioComponent,
  StudioExportItem,
  StudioFile,
  StudioHostAdapter,
  StudioOutMessage,
  StudioPostResult,
  StudioProject,
  StudioState,
  StudioUpdate,
} from '../api.js'
import { ArtboardMoreMenu, Fold, type FoldedItem } from './artboard-more.js'
import { capturePage } from './capture-page.js'
import {
  ActionsPill,
  CanvasPill,
  EmptyPill,
  MenuChip,
  MenuRow,
  MoreMenu,
  PageHeader,
  type Status,
  StatusLine,
  type Switchers,
} from './chrome.js'
import { chromeLayout, switcherRoom } from './chrome-layout.js'
import { assistantSettled, mergeComments } from './comments-sync.js'
import {
  DESIGN_COMMANDS,
  DesignFindingsButton,
  DesignFindingsItems,
  DesignMenu,
  DesignMenuItems,
  findingsTitle,
  type StudioDesignCommand,
} from './design.js'
import {
  browserSavePicker,
  type ExportDestination,
  type ExportDestinations,
  type ExportList,
  ExportMenu,
  ExportMenuItems,
  type ExportRequest,
  type ExportScopes,
  exportedStatus,
  rememberDestination,
  revealLabel,
  type SaveOutcome,
  savedDestination,
  saveExported,
} from './export.js'
import {
  commentItem,
  elementItem,
  isTextField,
  type NotePlace,
  noteMessage,
  placeItem,
  zoomKey,
} from './host-notes.js'
import { onPageZoomStep, zoomCanvasBy } from './page-zoom-input.js'
import type { PageZoomStep } from './page-zoom-levels.js'
import { ShareMenu, SharePanel, type ShareProps } from './share.js'
import { GridIcon, SquareIcon } from './switcher.js'
import { UpdateNotice } from './update-notice.js'
import { usePageView } from './use-page-view.js'
import { useStudioArtboards } from './use-studio-artboards.js'

/** The Studio inserts from the Components panel only; its toolbar is for tools. */
const PANEL_INSERTABLES = LIBRARY_INSERTABLES.map((entry) => ({ ...entry, toolbar: false }))

export type StudioAppProps = {
  api: StudioApi
  /** The app around the Studio; without one (a plain browser tab) nothing is sent to a chat. */
  host?: StudioHostAdapter
  /** The project shown first (its key). Default: the URL's `canvas`, else the first project. */
  project?: string
  /** The file shown first (its slug). Default: the URL's `file`, else the project's own. */
  file?: string
  /**
   * An artboard of that file to open on: once it is on the canvas, it is selected and the camera
   * fits its width at the top (an inline card's click on it).
   */
  artboard?: string
  /**
   * Stays on one project: `project`, else the URL's `canvas` when it opens, else the first the
   * state lists. No project switcher, a host's `canvas` message for another project and later
   * changes of the address are ignored, and the state is asked for that project only
   * (`StudioApi.state` with `only`), so the page never gets the others' names or folders. Files
   * of the project still switch. For a host whose page belongs to one folder; its server should
   * also limit the routes (`allowedProjects` of `createStudioHandler`). Default `false`.
   */
  lockProject?: boolean
  /** The canvas's language. Default `en`. */
  locale?: CanvasLocale
  /** The agent's name on the canvas. Default "Agent". */
  agentName?: string
  /** More header actions per artboard, before the Studio's own. */
  renderArtboardActions?: (file: StudioFile, artboardId: string) => ReactNode
  /**
   * The Design menu's passes (sent to the host as a `design` message). Default
   * {@link DESIGN_COMMANDS}; `[]` hides the menu. Without a host there is no menu.
   */
  designCommands?: readonly StudioDesignCommand[]
  /**
   * The live agent session's URL. Default: the hub of the state (`ws://127.0.0.1:<hubPort>`).
   * A function gets the hub's port from the state (`undefined` while unknown or without a hub)
   * and returns the URL, or `undefined` for no live session: a host that binds each panel to
   * its project puts a token in the path, such as
   * `(port) => port ? \`ws://127.0.0.1:${port}/${token}/live\` : undefined`.
   */
  liveUrl?: string | ((hubPort: number | undefined) => string | undefined)
  /**
   * Keeps `?canvas=<project>&file=<slug>` in the page's address. Default `true`; `false` for a
   * page whose address is not its own (an MCP App's sandbox).
   */
  syncAddress?: boolean
  /** Stills of the artboards off screen (`ArtboardCanvas`'s `stills`). Default `true`. */
  stills?: boolean
  /** How often the state is read, in ms. Default 1000. */
  pollInterval?: number
  /**
   * What the canvas asks of the page around it: images (`pickImage`, `uploadMedia`), links,
   * fonts, the color picker. The assistant's name comes from `agentName`.
   */
  canvasHost?: Omit<CanvasHost, 'assistant'>
  /** The file and artboard shown, and the agent session's status, as they change. */
  onViewChange?: (view: StudioView) => void
  /**
   * Inside a page zoom shell (`startPageZoomShell`), each page zoom step the shell undid zooms
   * the canvas by the same ratio, or back to 100%. Return `false` to skip one (the host zoomed
   * the canvas for the same key already).
   */
  onPageZoomStep?: (step: PageZoomStep) => unknown
}

/** What the Studio shows, for the page around it (an export button, a connect button). */
export type StudioView = {
  project: string
  file: StudioFile
  /** The artboard selected (or shown in the page view). */
  artboard?: { id: string; name: string }
  /** The live agent session; `off` without a live URL. */
  agent: AgentSession['status']
  /** Why the live session stopped (another protocol version). */
  agentError?: string
}

const POLL_MS = 1000
/** How many comments left here go to the host's context at most. */
const NOTED_COMMENTS = 10
const COMMENTS_SAVE_DELAY_MS = 500
/** The selection goes to the host once it held this long (a drag selects many on the way). */
const SELECTION_DELAY_MS = 150
/** `activity` messages at most this often. */
const ACTIVITY_INTERVAL_MS = 100
/** One "the agent works in another file" notice per file at most this often. */
const NOTICE_MS = 8000
/** The agent quiet this long after it was asked to update a version: its turn is over. */
const SCREEN_QUIET_MS = 45_000
/**
 * A Studio locked on a project the server does not serve: in a chat with two canvas4agents
 * servers (two connectors), the host reached the other one.
 */
export const WRONG_SERVER_HINT =
  'The canvas4agents server that answered does not serve this project: another canvas4agents connector may have answered. Keep one enabled, or ask the agent to open the Studio from the one that holds this canvas.'

const EMPTY_HINT =
  'No artboards yet. Ask the agent for a page or a component, or for a few variations of one.'
const USER = 'You'

const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

/** A move of the layout made here, for undo and redo: the layout before and after it. */
type LayoutStep = { before: LayoutItem[]; after: LayoutItem[]; id: string }

const layoutOf = (list: readonly LayoutItem[]): LayoutItem[] =>
  list.map(({ id, row, column, platform, screen }) => ({
    id,
    ...(platform ? { platform } : {}),
    ...(screen ? { screen } : {}),
    ...(row ? { row } : {}),
    ...(column ? { column } : {}),
  }))

/** Where an artboard is in a layout, for people: `row 2 "Mobile", column 1`. */
export function layoutPlace(list: readonly LayoutItem[], id: string): string | undefined {
  for (const row of layoutRows(list)) {
    const cell = row.cells.find((entry) => entry.item.id === id)
    if (cell) {
      return `row ${row.number}${row.name ? ` ${JSON.stringify(row.name)}` : ''}, column ${cell.column}`
    }
  }
  return undefined
}

/** The live session's URL from the `liveUrl` option and the state's hub port. */
export function liveUrlFor(
  liveUrl: StudioAppProps['liveUrl'],
  hubPort: number | null | undefined,
): string | undefined {
  const port = hubPort ?? undefined
  if (typeof liveUrl === 'function') return liveUrl(port)
  return liveUrl ?? (port ? `ws://127.0.0.1:${port}` : undefined)
}

function queryParam(name: string): string | null {
  if (typeof location === 'undefined') return null
  return new URLSearchParams(location.search).get(name)
}

/** Keeps `?canvas=<project>&file=<slug>` in the address, so a reload shows the same file. */
function replaceQuery(project: string, file: string | null) {
  if (typeof location === 'undefined' || typeof history === 'undefined') return
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return
  try {
    const params = new URLSearchParams(location.search)
    params.set('canvas', project)
    if (file) params.set('file', file)
    else params.delete('file')
    history.replaceState(history.state, '', `${location.pathname}?${params}${location.hash}`)
  } catch {}
}

type StatusEntry = { value: Status; at: number }

/**
 * The Studio: a project's canvas files on a canvas, kept in step with a {@link StudioApi}, with
 * the agent's live session and presence, comments, "Keep this", the Insert panel and page mode.
 */
export function StudioApp(props: StudioAppProps) {
  const { api, host, pollInterval = POLL_MS, syncAddress = true, lockProject = false } = props
  const [state, setState] = useState<StudioState>()
  const [error, setError] = useState<string>()
  const [projectKey, setProjectKey] = useState(
    () => props.project ?? (syncAddress ? queryParam('canvas') : null),
  )
  const projectKeyRef = useRef(projectKey)
  projectKeyRef.current = projectKey
  const [fileSlug, setFileSlug] = useState(
    () => props.file ?? (syncAddress ? queryParam('file') : null),
  )
  const [tick, refresh] = useReducer((count: number) => count + 1, 0)
  const [submittedAt, setSubmittedAt] = useState<number>()
  // Here, so a status (such as Undo) outlasts a switch of file for the rest of its time.
  const [status, setStatusEntry] = useState<StatusEntry>()
  const setStatus = useCallback(
    (value: Status | undefined) =>
      setStatusEntry(value === undefined ? undefined : { value, at: Date.now() }),
    [],
  )

  // Here, so a dismissed notice stays away through a switch of file.
  const [dismissed, setDismissed] = useState<string>()
  const dismissUpdate = useCallback(
    (version: string) => {
      setDismissed(version)
      void api.dismissUpdate?.(version).catch(() => {})
    },
    [api],
  )

  useEffect(() => {
    void tick
    let stopped = false
    const poll = async () => {
      try {
        const next = await api.state(projectKey, fileSlug, lockProject ? { only: true } : undefined)
        if (stopped) return
        setState(next)
        setError(undefined)
      } catch (cause) {
        if (!stopped) setError(message(cause))
      }
    }
    void poll()
    const timer = setInterval(() => void poll(), pollInterval)
    return () => {
      stopped = true
      clearInterval(timer)
    }
  }, [api, projectKey, fileSlug, pollInterval, tick, lockProject])

  const asked = state?.projects.find((entry) => entry.key === projectKey)
  // Locked: never another project than the one asked for (the first listed until one is).
  const project = lockProject && projectKey !== null ? asked : (asked ?? state?.projects[0])
  const shownKey = project?.key
  useEffect(() => {
    if (lockProject && projectKeyRef.current === null && shownKey) setProjectKey(shownKey)
  }, [lockProject, shownKey])

  const hostRef = useRef(host)
  hostRef.current = host
  const helloSent = useRef(false)
  useEffect(() => {
    if (!project || helloSent.current) return
    helloSent.current = true
    void Promise.resolve(
      hostRef.current?.post({ type: 'hello', project: project.key, file: project.file.slug }),
    ).catch(() => {})
  }, [project])

  const switchProject = useCallback(
    (key: string, slug: string | null = null) => {
      const current = projectKeyRef.current
      if (lockProject && current !== null && key !== current) return
      setProjectKey(key)
      setFileSlug(slug)
      if (syncAddress) replaceQuery(key, slug)
    },
    [syncAddress, lockProject],
  )
  const switchFile = useCallback(
    (key: string, slug: string) => {
      switchProject(key, slug)
      void api.openFile(key, slug).catch(() => {})
    },
    [api, switchProject],
  )

  useEffect(
    () =>
      host?.onMessage?.((incoming) => {
        if (incoming.type === 'canvas' && typeof incoming.project === 'string') {
          switchProject(incoming.project, incoming.file ?? null)
        } else if (incoming.type === 'submitted') {
          setSubmittedAt(Date.now())
        }
      }),
    [host, switchProject],
  )

  if (!state || !project) {
    return (
      <div className="c4a-root c4a-studio-blank">
        <p className="c4a-studio-hint">
          {error
            ? `The Studio server did not answer: ${error}`
            : !state
              ? ''
              : lockProject && projectKey !== null
                ? WRONG_SERVER_HINT
                : EMPTY_HINT}
        </p>
      </div>
    )
  }
  return (
    <CommentsLoader
      {...props}
      hubPort={state.hubPort}
      key={project.file.key}
      onStatus={setStatus}
      onSwitchFile={(slug) => switchFile(project.key, slug)}
      onSwitchProject={switchProject}
      project={project}
      projects={lockProject ? [project] : state.projects}
      refresh={refresh}
      status={status}
      submittedAt={submittedAt}
      onDismissUpdate={dismissUpdate}
      update={state.update?.latest === dismissed ? undefined : state.update}
    />
  )
}

type CanvasProps = Omit<StudioAppProps, 'project' | 'file'> & {
  project: StudioProject
  projects: readonly StudioProject[]
  hubPort: number | null
  status: StatusEntry | undefined
  submittedAt: number | undefined
  onStatus: (status: Status | undefined) => void
  update: StudioUpdate | undefined
  onDismissUpdate: (version: string) => void
  onSwitchFile: (slug: string) => void
  onSwitchProject: (key: string) => void
  /** Reads the state now (after a change made here). */
  refresh: () => void
}

/** Loads the file's saved comments before the editor starts with them. */
function CommentsLoader(props: CanvasProps) {
  const [comments, setComments] = useState<CanvasComment[]>()
  const { api } = props
  const key = props.project.file.key
  useEffect(() => {
    let stopped = false
    api
      .comments(key)
      .catch(() => [])
      .then((list) => {
        if (stopped) return
        setComments(
          (list as CanvasComment[]).filter(
            (comment) =>
              comment && typeof comment.id === 'string' && typeof comment.artboardId === 'string',
          ),
        )
      })
    return () => {
      stopped = true
    }
  }, [api, key])
  if (!comments) return <div className="c4a-root c4a-studio-blank" />
  return <StudioCanvas {...props} initialComments={comments} />
}

type ProjectComponents = {
  loaded: boolean
  file: string | null
  limit?: number
  list: StudioComponent[]
  styles?: Record<string, string>
}

function StudioCanvas({
  api,
  host,
  project,
  projects,
  hubPort,
  status,
  submittedAt,
  onStatus: setStatus,
  update,
  onDismissUpdate,
  onSwitchFile,
  onSwitchProject,
  refresh,
  initialComments,
  locale = 'en',
  agentName = 'Agent',
  renderArtboardActions,
  designCommands = DESIGN_COMMANDS,
  liveUrl,
  stills = true,
  canvasHost,
  onViewChange,
  onPageZoomStep: claimPageZoomStep,
  artboard: openOn,
}: CanvasProps & { initialComments: CanvasComment[] }) {
  const file = project.file
  const copy = useMemo(
    () => createCanvasCopy(locale, { assistantName: agentName }),
    [locale, agentName],
  )
  const assistant = useMemo(() => ({ name: agentName }), [agentName])
  const files = useStudioArtboards({ api, file: file.key, listed: project.artboards })
  const stillStore = useMemo<StillStore | undefined>(() => {
    if (!api.readStill || !api.saveStill) return undefined
    return {
      get: async (key) => api.readStill?.(file.key, key),
      put: async (key, still) => api.saveStill?.(file.key, key, still),
    }
  }, [api, file.key])
  const comments = useLocalComments({ authorName: USER, initial: initialComments })
  const [panel, setPanel] = useState<'settings' | 'comments' | null>(null)
  const [propertiesRequest, setPropertiesRequest] = useState(0)
  const [preview, setPreview] = useState<string>()
  const [previewView, setPreviewView] = useState<'page' | PreviewSizes>('page')
  const openPreview = useCallback((id: string, view: 'page' | PreviewSizes = 'page') => {
    setPreviewView(view)
    setPreview(id)
  }, [])
  // Exports are drawn one at a time; the menus stay open to the next ones meanwhile.
  const exportQueue = useRef<{ last: Promise<unknown>; count: number; note: string }>({
    last: Promise.resolve(),
    count: 0,
    note: '',
  })
  const [components, setComponents] = useState<ProjectComponents>({
    loaded: false,
    file: null,
    list: [],
  })

  const post = useCallback(
    async (outgoing: StudioOutMessage): Promise<StudioPostResult> => {
      if (!host) return false
      try {
        return await host.post(outgoing)
      } catch {
        return false
      }
    },
    [host],
  )
  /** Sends a note for the chat; the status line says what became of it. */
  const tell = useCallback(
    async (outgoing: StudioOutMessage, done: string) => {
      if (host?.sendNotice) setStatus(host.sendNotice)
      const told = await post(outgoing)
      setStatus(typeof told === 'string' ? told : told ? done : 'Could not send it to the chat')
    },
    [host, post, setStatus],
  )
  // The Chat, "Send to the agent" and Design actions: only for a host that passes notes on.
  const chat = Boolean(host) && host?.chat !== false
  const attempt = (action: () => Promise<void>, failed: string) =>
    void action().catch((cause) => setStatus(`${failed}: ${message(cause)}`))

  const nameOf = useCallback(
    (id: string) => project.artboards.find((artboard) => artboard.id === id)?.name ?? id,
    [project.artboards],
  )
  /** Where an artboard is, for the notes: its id as the agent's tools take it. */
  const placeOf = useCallback(
    (id: string): NotePlace => ({
      projectKey: project.key,
      projectName: project.name,
      fileName: file.name,
      artboard: `${file.slug}:${id}`,
      name: nameOf(id),
    }),
    [project.key, project.name, file.name, file.slug, nameOf],
  )

  const askAssistant = useCallback(
    (comment: CanvasComment, text: string) => {
      const place = placeOf(comment.artboardId)
      void tell(
        noteMessage(commentItem(place, comment, text), place),
        'Sent the comment to the chat',
      )
    },
    [placeOf, tell],
  )

  // The Insert panel with the library and the project's components, read each time it opens.
  const insertPanel = useInsertPanel({ enabled: files.artboards.length > 0 })
  useEffect(() => {
    if (!insertPanel.open) return
    let stopped = false
    api
      .components(project.key)
      .then((answer) => {
        if (stopped) return
        setComponents({
          loaded: true,
          file: answer.file?.name ?? null,
          limit: answer.limit,
          list: answer.components,
          ...(answer.styles ? { styles: answer.styles } : {}),
        })
      })
      .catch(() => {
        if (!stopped) setComponents((current) => ({ ...current, loaded: true }))
      })
    return () => {
      stopped = true
    }
  }, [insertPanel.open, api, project.key])
  const insertables = useMemo(
    () => [
      ...PANEL_INSERTABLES,
      ...projectInsertables(components.list, {
        ...(components.limit ? { limit: components.limit } : {}),
        ...(components.styles ? { styles: components.styles } : {}),
      }),
    ],
    [components],
  )
  const groupNotes = useMemo(
    () => ({
      [PROJECT_GROUP]: components.loaded
        ? `Mark elements with data-component="Name" on the ${components.file ?? 'Components'} file to reuse them here.`
        : 'Loading the project’s components…',
    }),
    [components.loaded, components.file],
  )

  const pageKeys = useRef<
    ((input: Parameters<typeof insertPanel.keyHandler>[0]) => boolean) | null
  >(null)
  const exportMenu = usePopover()
  const shareMenu = usePopover()
  const setExportOpen = exportMenu.setOpen
  // The Export menu's recent exports: the project's export folder (read when the menu opens) and
  // what this page saved (a host's download may say where, outside the folder).
  const [savedExports, setSavedExports] = useState<StudioExportItem[]>([])
  // Paths of files the server wrote this session and said it opens (its "Save as…" answer).
  const serverOpens = useRef(new Set<string>())
  const [destination, setDestination] = useState<ExportDestination>(savedDestination)
  const [listedExports, setListedExports] = useState<{
    project: string
    items: StudioExportItem[]
    open: boolean
  }>()
  const projectKey = project.key
  useEffect(() => {
    if (!exportMenu.open || !api.exports) return
    let live = true
    api
      .exports(projectKey)
      .then(({ exports, open }) => {
        if (!live) return
        const items = exports.map((item) => ({ ...item, project: projectKey }))
        setListedExports({ project: projectKey, items, open })
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [exportMenu.open, api, projectKey])
  const hasArtboards = useRef(false)
  hasArtboards.current = files.artboards.length > 0
  // ⇧⌘E opens the Export menu of the top right pill (shown while the file has artboards).
  const exportKey = useCallback(
    (input: Parameters<typeof insertPanel.keyHandler>[0]) => {
      if (input.phase !== 'down' || !(input.meta || input.ctrl) || !input.shift || input.alt) {
        return false
      }
      if (input.key.toLowerCase() !== 'e' || !hasArtboards.current) return false
      setExportOpen((open) => !open)
      return true
    },
    [setExportOpen],
  )
  // R opens the ruler on the artboard in use, or on the first one.
  const rulerTarget = useRef<string | undefined>(undefined)
  const rulerKey = useCallback(
    (input: Parameters<typeof insertPanel.keyHandler>[0]) => {
      if (input.phase !== 'down' || input.meta || input.ctrl || input.alt || input.shift) {
        return false
      }
      if (input.key.toLowerCase() !== 'r' || !rulerTarget.current) return false
      openPreview(rulerTarget.current, 'ruler')
      return true
    },
    [openPreview],
  )
  // Undo of the layout: a move made here is undone (by another arrange) while it is the latest
  // thing done; an edit of an artboard after it makes ⌘Z undo the edit, and the moves before it
  // are no longer undone.
  const layoutHistory = useRef<{ undo: LayoutStep[]; redo: LayoutStep[]; latest: boolean }>({
    undo: [],
    redo: [],
    latest: false,
  })
  const [, layoutChanged] = useReducer((count: number) => count + 1, 0)
  const filesRef = useRef(files)
  filesRef.current = files
  const editChange = files.onChange
  const onEdit = useCallback(
    (id: string, html: string) => {
      layoutHistory.current = { undo: [], redo: [], latest: false }
      editChange(id, html)
    },
    [editChange],
  )
  const stepLayout = useRef<(direction: 'undo' | 'redo') => boolean>(() => false)
  const editor = useCanvasEditor({
    artboards: files.artboards,
    copy,
    onChange: onEdit,
    onHistory: (direction) => stepLayout.current(direction),
    comments,
    currentUserName: USER,
    insertables,
    keyHandlers: [
      exportKey,
      rulerKey,
      insertPanel.keyHandler,
      (input) => pageKeys.current?.(input) ?? false,
    ],
    ...(chat ? { onAskAssistant: askAssistant } : {}),
  }) // The artboard to open on: selected and focused once the canvas has laid it out (a few frames).
  const openedOn = useRef(false)
  const hasOpenOn = Boolean(openOn && files.artboards.some((entry) => entry.id === openOn))
  useEffect(() => {
    if (!openOn || !hasOpenOn || openedOn.current) return
    let frame = 0
    let tries = 0
    const attempt = () => {
      if (editor.camera.artboardRect(openOn)) {
        openedOn.current = true
        editor.selectArtboard(openOn)
        editor.camera.focusArtboard(openOn)
        return
      }
      if (++tries < 120) frame = requestAnimationFrame(attempt)
    }
    attempt()
    return () => cancelAnimationFrame(frame)
  }, [openOn, hasOpenOn, editor])

  const url = liveUrlFor(liveUrl, hubPort)
  const agent = useAgentSession({
    editor,
    comments,
    collection: file.slug,
    project: project.key,
    enabled: Boolean(url),
    ...(url ? { url } : {}),
  })
  const [streamed, setStreamed] = useState<ActivityState>(EMPTY_ACTIVITY)
  useEffect(() => api.activity?.(project.key, setStreamed), [api, project.key])
  const activity = api.activity ? streamed : agent.activity

  const ids = useMemo(() => files.artboards.map((artboard) => artboard.id), [files.artboards])
  const view = usePageView({ editor, ids })
  pageKeys.current = view.keyHandler

  // Comments are saved with the file, a moment after they change.
  const commentList = comments.comments
  const firstComments = useRef(true)
  // What was read from the server last: no need to save it back.
  const loadedComments = useRef<readonly CanvasComment[] | null>(null)
  useEffect(() => {
    if (firstComments.current) {
      firstComments.current = false
      return
    }
    if (commentList === loadedComments.current) return
    const timer = setTimeout(() => {
      void api
        .saveComments(file.key, commentList)
        .catch((cause) => setStatus(`Could not save the comments: ${message(cause)}`))
    }, COMMENTS_SAVE_DELAY_MS)
    return () => clearTimeout(timer)
  }, [commentList, file.key, api, setStatus])

  // The saved comments changed (the agent replied on disk, another page saved): read them again
  // and add what this page lacks.
  const knownComments = useRef(new Set<string>())
  for (const comment of commentList) knownComments.current.add(comment.id)
  const commentsRef = useRef(comments)
  commentsRef.current = comments
  const commentsVersion = project.commentsVersion
  const firstVersion = useRef(commentsVersion)
  useEffect(() => {
    if (commentsVersion === undefined || commentsVersion === firstVersion.current) return
    firstVersion.current = commentsVersion
    let stopped = false
    api
      .comments(file.key)
      .then((saved) => {
        if (stopped) return
        const current = commentsRef.current
        const merged = mergeComments(
          current.comments,
          (saved as CanvasComment[]).filter(
            (comment) =>
              comment && typeof comment.id === 'string' && typeof comment.artboardId === 'string',
          ),
          knownComments.current,
        )
        if (!merged) return
        loadedComments.current = merged
        current.load(merged)
      })
      .catch(() => {})
    return () => {
      stopped = true
    }
  }, [commentsVersion, api, file.key])

  // The agent's captures when the server cannot reach this page (the Studio in a chat): drawn in
  // a hidden frame of their own, whatever the canvas shows (another file, an artboard asleep as a
  // still or off screen); the canvas does not move.
  const captureRefs = useRef({ editor, file: file.slug })
  captureRefs.current = { editor, file: file.slug }
  useEffect(
    () =>
      api.onCaptureRequest?.(project.key, async (request) => {
        const { editor: current, file: shownFile } = captureRefs.current
        const page = await capturePage(api, project.key, current, shownFile, request)
        return captureArtboardPage(
          {
            ...page,
            viewportHeight: viewHeight(current.viewport),
            ...(current.bridge ? { bridge: current.bridge } : {}),
          },
          {
            ...(request.rect ? { rect: request.rect } : {}),
            ...(request.width ? { width: request.width } : {}),
            ...(request.times?.length ? { times: request.times } : {}),
          },
        )
      }),
    [api, project.key],
  )

  // A comment sent to the agent that it did not answer: "working on it" until its turn is over.
  const [now, setNow] = useState(() => Date.now())
  /** The versions of a screen the agent was asked to bring up to date, until its turn ends. */
  const [updatingScreen, setUpdatingScreen] = useState<{ ids: string[]; at: number }>()
  const screenWaits =
    updatingScreen !== undefined &&
    (activity.status.busy ||
      now - Math.max(updatingScreen.at, activity.events.at(-1)?.at ?? 0) < SCREEN_QUIET_MS)
  const waitingOnAgent = screenWaits || commentList.some((comment) => awaitingAssistant(comment))
  useEffect(() => {
    if (!waitingOnAgent) return
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [waitingOnAgent])

  // The host's zoom and view commands (keys its window keeps for itself).
  const live = useRef({ editor, view, claimPageZoomStep })
  live.current = { editor, view, claimPageZoomStep }
  // A page zoom the shell undid zooms the canvas instead (page-zoom-shell.ts).
  useEffect(
    () =>
      onPageZoomStep((step) => {
        if (live.current.claimPageZoomStep?.(step) === false) return
        if (step.kind === 'ratio') zoomCanvasBy(step.ratio)
        else {
          const key = zoomKey('reset')
          if (key) live.current.editor.handleKey(key)
        }
      }),
    [],
  )
  useEffect(
    () =>
      host?.onMessage?.((incoming) => {
        if (incoming.type === 'zoom') {
          const key = zoomKey(incoming.action)
          if (key) live.current.editor.handleKey(key)
        } else if (incoming.type === 'view') {
          const { view } = live.current
          if (incoming.action === 'canvas' || incoming.action === 'page')
            view.setMode(incoming.action)
          else view.toggle()
        }
      }),
    [host],
  )

  // The selected element goes to the host (an `@` mention, "add to the chat") once it settles.
  const { selection, hover, revision, tool } = editor
  const selected = selection
    ? `${selection.artboardId}\n${selection.node.path}\n${selection.node.tag}`
    : ''
  const reportSelection = useRef<() => void>(() => {})
  reportSelection.current = () => {
    const current = live.current.editor.selection
    if (!current) {
      void post({ type: 'selection', project: project.key, artboard: null })
      return
    }
    const place = placeOf(current.artboardId)
    const item = elementItem(place, editor.htmlOf(current.artboardId), current.node)
    void post({ ...noteMessage(item, place), type: 'selection' })
  }
  const hasHost = Boolean(host)
  useEffect(() => {
    void selected
    if (!hasHost) return
    const timer = setTimeout(() => reportSelection.current(), SELECTION_DELAY_MS)
    return () => clearTimeout(timer)
  }, [selected, hasHost])

  // The comments left here since the Studio opened, still open and not sent: a host may keep them
  // in the agent's context, so a pin the person just left is known without a message.
  const openedAt = useRef(new Date().toISOString())
  const leftHere = useMemo(
    () =>
      commentList
        .filter(
          (comment) =>
            comment.createdAt >= openedAt.current &&
            !comment.resolvedAt &&
            !comment.sentToAssistant &&
            !comment.replies?.some((reply) => reply.author === 'assistant'),
        )
        .slice(-NOTED_COMMENTS),
    [commentList],
  )
  const leftSignature = leftHere.map((comment) => `${comment.id}\n${comment.body}`).join('\n')
  const firstLeft = useRef(true)
  const leftRef = useRef(leftHere)
  leftRef.current = leftHere
  useEffect(() => {
    void leftSignature
    if (firstLeft.current) {
      firstLeft.current = false
      if (!leftRef.current.length) return
    }
    if (!hasHost) return
    void post({
      type: 'comments',
      project: project.key,
      file: file.slug,
      comments: leftRef.current.map((comment) => {
        const place = placeOf(comment.artboardId)
        return noteMessage(commentItem(place, comment, comment.body), place)
      }),
    })
  }, [leftSignature, hasHost, post, project.key, file.slug, placeOf])

  // The host's index of the project follows files and artboards made, renamed or deleted.
  const filesSignature = JSON.stringify([
    project.files.map((entry) => [entry.slug, entry.name, entry.count]),
    project.artboards.map((artboard) => [artboard.id, artboard.name]),
  ])
  const firstSignature = useRef(true)
  useEffect(() => {
    void filesSignature
    if (firstSignature.current) {
      firstSignature.current = false
      return
    }
    void post({ type: 'files', project: project.key, file: file.slug })
  }, [filesSignature, project.key, file.slug, post])

  // Interaction, so a host that redraws its embed only on demand keeps drawing for a moment.
  const lastActivity = useRef(0)
  const touch = useCallback(() => {
    const now = Date.now()
    if (now - lastActivity.current < ACTIVITY_INTERVAL_MS) return
    lastActivity.current = now
    void post({ type: 'activity' })
  }, [post])
  useEffect(() => {
    void [hover, selection, revision, tool, panel, preview, insertPanel.open, view.mode]
    if (hasHost) touch()
  }, [
    hover,
    selection,
    revision,
    tool,
    panel,
    preview,
    insertPanel.open,
    view.mode,
    hasHost,
    touch,
  ])
  useEffect(() => {
    if (!hasHost) return
    const events = ['pointerdown', 'pointermove', 'wheel', 'keydown'] as const
    for (const type of events)
      window.addEventListener(type, touch, { capture: true, passive: true })
    // A text field or an artboard has the keyboard: the host lets its own shortcuts through.
    let typing = false
    const report = () => {
      const active = document.activeElement
      const next = isTextField(active) || active instanceof HTMLIFrameElement
      if (next === typing) return
      typing = next
      const outgoing = { type: 'typing' as const, on: next }
      void post(outgoing)
    }
    const later = () => setTimeout(report, 0)
    document.addEventListener('focusin', report)
    document.addEventListener('focusout', later)
    window.addEventListener('blur', later)
    return () => {
      for (const type of events) window.removeEventListener(type, touch, { capture: true })
      document.removeEventListener('focusin', report)
      document.removeEventListener('focusout', later)
      window.removeEventListener('blur', later)
    }
  }, [hasHost, touch, post])

  // The agent in another file: the Studio goes there when it creates artboards or needs the
  // Studio on that file (capture, a comment reply), else says so with a way to go.
  const noticed = useRef(new Map<string, number>())
  const onOtherFile = useCallback(
    (slug: string) => {
      const name = project.files.find((entry) => entry.slug === slug)?.name ?? slug
      const last = [...activity.events].reverse().find((event) => event.file === slug)
      const follow =
        !last || last.action === 'create' || last.action === 'capture' || last.action === 'reply'
      if (follow) {
        setStatus(`Opened ${name}: the agent is working there`)
        onSwitchFile(slug)
        return
      }
      if (Date.now() - (noticed.current.get(slug) ?? 0) < NOTICE_MS) return
      noticed.current.set(slug, Date.now())
      setStatus({
        text: `The agent is working in ${name}`,
        action: { label: `Open ${name}`, run: () => onSwitchFile(slug) },
      })
    },
    [project.files, activity.events, onSwitchFile, setStatus],
  )

  const keep = useKeepProposal({
    editor,
    artboards: project.artboards,
    onKeep: async (id, _others, options) => {
      try {
        const result = await api.keepProposal(file.key, id, options)
        refresh()
        const place = { ...placeOf(result.kept.id), name: result.kept.name }
        const item: ContextItem = {
          type: 'choice',
          ...placeItem(place),
          group: result.kept.group,
          removed: result.removed.map((artboard) => artboard.name),
          ...(result.replaced ? { replaced: result.replaced.name } : {}),
        }
        const told = host ? await post(noteMessage(item, place)) : true
        const count = result.removed.length
        setStatus({
          text: `Kept ${result.kept.name}; deleted ${count} other${count === 1 ? '' : 's'}${result.replaced ? ` and ${result.replaced.name}` : ''}${told ? '' : ' (the chat did not get it)'}`,
          action: {
            label: 'Undo',
            run: () =>
              attempt(async () => {
                const { restored } = await api.restoreProposals(file.key, result.trash)
                refresh()
                setStatus(
                  `Restored ${restored.length} ${result.replaced ? 'artboard' : 'proposal'}${restored.length === 1 ? '' : 's'}`,
                )
              }, 'Could not undo'),
          },
        })
      } catch (cause) {
        setStatus(`Could not keep it: ${message(cause)}`)
      }
      return undefined
    },
  })

  const captionArtboard = useCallback(
    (id: string, caption: string) => {
      api
        .captionArtboard?.(file.key, id, caption)
        .then(() => refresh())
        .catch((cause) => setStatus(`Could not save the caption: ${message(cause)}`))
    },
    [api, file.key, refresh, setStatus],
  )

  /** A person says the versions of a screen agree as they are. */
  const syncScreen = useCallback(
    (id: string) => {
      // What is being saved counts: the versions to agree on are the ones shown.
      filesRef.current
        .settle()
        .then(() => api.syncScreen?.(file.key, id))
        .then(() => refresh())
        .catch((cause) => setStatus(`Could not save it: ${message(cause)}`))
    },
    [api, file.key, refresh, setStatus],
  )

  /** Deletes an artboard: its "⋯" menu asks first. */
  const remove = (id: string) => {
    attempt(async () => {
      await files.remove(id)
      refresh()
      setStatus(`Deleted ${nameOf(id)}`)
    }, 'Could not delete')
  }

  /** An artboard dragged on the canvas: moved at once, saved, and told to the agent. */
  const arrangeArtboards = (moves: ArrangeMove[], id: string) => {
    const save = files.arrange
    if (!save) return
    const before = layoutOf(files.artboards)
    attempt(
      async () => {
        const result = await save(moves)
        if (result.status === 'conflict') {
          setStatus('The layout changed meanwhile (the agent moved artboards): nothing moved')
          return
        }
        const after = layoutOf(result.artboards)
        const history = layoutHistory.current
        history.undo = [...history.undo, { before, after, id }].slice(-50)
        history.redo = []
        history.latest = true
        layoutChanged()
        setStatus({
          text: `Moved ${nameOf(id)}`,
          action: { label: 'Undo', run: () => void stepLayout.current('undo') },
        })
        tellMoved(id, after)
      },
      `Could not move ${nameOf(id)}`,
    )
  }
  /** The agent's context hears of a move: the layout it knew is old. */
  const tellMoved = (id: string, layout: readonly LayoutItem[]) => {
    const place = placeOf(id)
    const where = layoutPlace(layout, id)
    void post(
      noteMessage({ type: 'move', ...placeItem(place), ...(where ? { place: where } : {}) }, place),
    )
  }
  stepLayout.current = (direction) => {
    const history = layoutHistory.current
    const stack = direction === 'undo' ? history.undo : history.redo
    const step = stack.at(-1)
    const save = filesRef.current.arrange
    if (!history.latest || !step || !save) return false
    stack.pop()
    const goal = direction === 'undo' ? step.before : step.after
    const moves = restoreMoves<LayoutItem>(filesRef.current.artboards, goal)
    if (!moves) {
      layoutChanged()
      setStatus(`Could not ${direction} the move of ${nameOf(step.id)}: its row is gone`)
      return true
    }
    const done = () => {
      ;(direction === 'undo' ? history.redo : history.undo).push(step)
      layoutChanged()
      setStatus(`${direction === 'undo' ? 'Undid' : 'Redid'} the move of ${nameOf(step.id)}`)
    }
    if (!moves.length) {
      done()
      return true
    }
    attempt(async () => {
      const result = await save(moves)
      if (result.status === 'conflict') {
        layoutHistory.current = { undo: [], redo: [], latest: false }
        layoutChanged()
        setStatus(`The layout changed meanwhile: could not ${direction} the move`)
        return
      }
      done()
      tellMoved(step.id, goal)
    }, `Could not ${direction} the move`)
    return true
  }

  const sendArtboard = (id: string, instruction?: string) => {
    const place = placeOf(id)
    void tell(
      {
        ...noteMessage({ type: 'artboard', ...placeItem(place) }, place),
        ...(instruction ? { instruction } : {}),
      },
      `Sent ${place.name} to the chat`,
    )
  }
  const sendElement = (instruction?: string) => {
    const current = editor.selection
    if (!current) return
    const place = placeOf(current.artboardId)
    const item = elementItem(place, editor.htmlOf(current.artboardId), current.node)
    void tell(
      { ...noteMessage(item, place), ...(instruction ? { instruction } : {}) },
      `Sent <${current.node.tag}> to the chat`,
    )
  }

  /** Asks the agent to bring versions of a screen up to date with the one that changed. */
  const updateScreen = (targets: string[], base: string) => {
    const [first] = targets
    if (!first) return
    const named = (id: string) => {
      const platform = files.artboards.find((artboard) => artboard.id === id)?.platform
      return `${platform ? PLATFORM_NAMES[platform] : 'other'} (${file.slug}:${id})`
    }
    setUpdatingScreen({ ids: targets, at: Date.now() })
    setNow(Date.now())
    sendArtboard(
      first,
      `Bring ${targets.length > 1 ? 'these versions' : 'this version'} of the screen up to date with the ${named(base)} one, which changed: ${targets.map(named).join(', ')}. Bring over what changed in content and design, and keep each platform's own navigation, controls and type. Pass synced: true in the last canvas_apply of each.`,
    )
  }

  // Chat where a note starts a turn in the host's chat: a field asks what to do first, on the
  // artboard or on the selected element (its path); the selection moving elsewhere closes it.
  // One field: Chat again on the same target focuses it (`request`), elsewhere moves it.
  const [asking, setAsking] = useState<{ artboardId: string; path?: string; request: number }>()
  const ask = (artboardId: string, path?: string) => {
    editor.setCommentDraft(undefined)
    editor.setThread(undefined)
    setAsking((current) => ({
      artboardId,
      ...(path !== undefined ? { path } : {}),
      request: (current?.request ?? 0) + 1,
    }))
  }
  const askingNode =
    asking?.path !== undefined &&
    selection?.artboardId === asking.artboardId &&
    selection.node.path === asking.path
      ? selection.node
      : undefined
  const askingLost = Boolean(asking?.path !== undefined && !askingNode)
  useEffect(() => {
    if (askingLost) setAsking(undefined)
  }, [askingLost])
  const chatPrompt: CanvasPrompt | undefined =
    asking && !askingLost
      ? {
          artboardId: asking.artboardId,
          ...(askingNode ? { node: askingNode } : {}),
          request: asking.request,
          placeholder: host?.instructionPlaceholder ?? 'Ask the agent about this…',
          onCancel: () => setAsking(undefined),
          onSubmit: (text) => {
            setAsking(undefined)
            if (askingNode) sendElement(text)
            else sendArtboard(asking.artboardId, text)
          },
        }
      : undefined

  const askDesign = (id: string, command: string, findings?: DesignFinding[]) => {
    const place = placeOf(id)
    void tell(
      {
        type: 'design',
        command,
        project: project.key,
        file: file.name,
        artboard: place.artboard,
        name: place.name,
        ...(findings ? { findings, lines: findingGroupLines(findings) } : {}),
      },
      command === 'fix'
        ? `Asked the agent to fix ${place.name}`
        : `Asked for ${command} on ${place.name}`,
    )
  }

  /** The artboard "This artboard" means: the active one, else the first. */
  const shownArtboard = () => editor.activeArtboardId ?? files.artboards[0]?.id
  /**
   * Exports and saves a file. `artboardId`: the artboard of an artboard export (default the one
   * shown); an element export takes the selection.
   */
  const runExport = (request: ExportRequest, artboardId = shownArtboard()) => {
    const selection = editor.selection
    const items =
      request.scope === 'all'
        ? files.artboards.map((artboard) => ({ artboardId: artboard.id }))
        : request.scope === 'element'
          ? selection
            ? [{ artboardId: selection.artboardId, path: selection.node.path }]
            : []
          : artboardId
            ? [{ artboardId }]
            : []
    if (!items.length) return
    const what =
      items.length > 1
        ? `${items.length} artboards`
        : nameOf((items[0] as { artboardId: string }).artboardId)
    const queue = exportQueue.current
    queue.count++
    // What it shows now, whatever is edited or opened while it waits its turn.
    const screen = { viewportHeight: viewHeight(editor.viewport), bridge: editor.bridge }
    const targets = Promise.all(
      items.map((item) =>
        editorExportTarget(editor, item.artboardId, 'path' in item ? item.path : undefined),
      ),
    )
    targets.catch(() => undefined)
    const progress = (label: string, at = '') => {
      const waiting = queue.count - 1
      setStatus(
        `${queue.note}Exporting ${label}…${at}${waiting > 0 ? ` (${waiting} more waiting)` : ''}`,
      )
    }
    if (queue.count === 1) progress(what)
    // With more to draw, how this one ended goes before the progress of the next.
    const finish = (text: string, status: Status = text) => {
      queue.count--
      queue.note = queue.count ? `${text} · ` : ''
      setStatus(status)
    }
    void (async () => {
      try {
        const key = project.key
        const name = exportedFileName(
          items.map((item) => ({
            // As the export draws it: the editor's name (with its group).
            name:
              editor.artboards.find((artboard) => artboard.id === item.artboardId)?.name ??
              nameOf(item.artboardId),
            ...('path' in item && item.path !== undefined ? { path: item.path } : {}),
          })),
          { format: request.format, scale: request.scale, name: file.name },
        )
        let missing = 0
        let shown = -1
        const draw = async () => {
          progress(name)
          const exported = await exportArtboards(await targets, {
            format: request.format,
            scale: request.scale,
            transparent: request.transparent,
            name: file.name,
            onProgress: (done, total) => {
              if (total > 1) progress(name, ` ${done} of ${total}`)
            },
            onFrame: (done, total) => {
              const percent = Math.floor((done / total) * 100)
              if (percent !== shown) progress(name, ` ${percent}%`)
              shown = percent
            },
            viewportHeight: screen.viewportHeight,
            ...(screen.bridge ? { bridge: screen.bridge } : {}),
          })
          missing = exported.missing?.length ?? 0
          return new Blob([exported.data as Uint8Array<ArrayBuffer>], { type: exported.mimeType })
        }
        const render = () => {
          const drawn = queue.last.then(draw)
          queue.last = drawn.catch(() => undefined)
          return drawn
        }
        const keep = api.saveExport?.bind(api)
        const keepAs = api.saveExportAs?.bind(api)
        const inProject = destination === 'project' && Boolean(keep)
        const outcome = await saveExported(name, render, {
          destination: inProject ? 'project' : 'choose',
          download: inProject ? undefined : host?.download?.bind(host),
          embedded: Boolean(host),
          picker: host ? undefined : browserSavePicker(),
          saveAs: keepAs && ((name, data) => keepAs(key, name, data)),
          save: keep && ((name, data) => keep(key, name, data)),
        })
        if (outcome.status === 'saved') {
          if (outcome.open && outcome.export.path) serverOpens.current.add(outcome.export.path)
          setSavedExports((list) => [{ ...outcome.export, project: key }, ...list].slice(0, 20))
        }
        const done = exportedStatus(name, outcome)
        const text = missing
          ? `${done}; ${missing} image${missing === 1 ? '' : 's'} or font${missing === 1 ? '' : 's'} could not be embedded`
          : done
        const actions = savedActions(outcome, key)
        finish(text, actions.length ? { text, actions } : text)
      } catch (cause) {
        finish(`Could not export ${what}: ${message(cause)}`)
      }
    })()
  }
  /**
   * The project's recent exports (newest first, at most 10) and what can be done with each: the
   * host's `openExport` / `revealExport`, else the server's for files of the export folder.
   */
  const recentExports = (): ExportList => {
    const listed = listedExports?.project === project.key ? listedExports : undefined
    const seen = new Set<string>()
    const items = [
      ...savedExports.filter((item) => item.project === project.key),
      ...(listed?.items ?? []),
    ]
      .sort((a, b) => b.time - a.time)
      .filter((item) => {
        const id = item.path ?? `${item.name}@${item.time}`
        if (seen.has(id)) return false
        seen.add(id)
        return true
      })
      .slice(0, 10)
    const attempt = (item: StudioExportItem, verb: string, action: () => unknown) => () =>
      void Promise.resolve()
        .then(action)
        .catch((cause) => setStatus(`Could not ${verb} ${item.name}: ${message(cause)}`))
    return {
      items,
      actions: (item) => {
        const opens = listed?.open || (item.path && serverOpens.current.has(item.path))
        const path = opens ? item.path : undefined
        const open = host?.openExport
          ? () => host.openExport?.(item)
          : path && api.openExport
            ? () => api.openExport?.(item.project, path)
            : undefined
        const reveal = host?.revealExport
          ? () => host.revealExport?.(item)
          : path && api.revealExport
            ? () => api.revealExport?.(item.project, path)
            : undefined
        return {
          ...(open ? { open: attempt(item, 'open', open) } : {}),
          ...(reveal ? { reveal: attempt(item, 'reveal', reveal) } : {}),
        }
      },
    }
  }
  /**
   * Show in Finder (Explorer, the folder) and Open for a file just saved, when the host or the
   * server can: the server only for a file it wrote, as its answer or the export list says.
   */
  const savedActions = (outcome: SaveOutcome, key: string) => {
    if (outcome.status !== 'saved') return []
    const item: StudioExportItem = { ...outcome.export, project: key }
    const listed = listedExports?.project === key ? listedExports : undefined
    const serverOpens = outcome.open ?? listed?.open ?? false
    const path = serverOpens ? item.path : undefined
    const run = (verb: string, action: () => unknown) => () =>
      void Promise.resolve()
        .then(action)
        .catch((cause) => setStatus(`Could not ${verb} ${item.name}: ${message(cause)}`))
    const reveal = host?.revealExport
      ? () => host.revealExport?.(item)
      : path && api.revealExport
        ? () => api.revealExport?.(key, path)
        : undefined
    const open = host?.openExport
      ? () => host.openExport?.(item)
      : path && api.openExport
        ? () => api.openExport?.(key, path)
        : undefined
    return [
      ...(reveal ? [{ label: revealLabel(), run: run('reveal', reveal) }] : []),
      ...(open ? [{ label: 'Open', run: run('open', open) }] : []),
    ]
  }
  /** Save as… or in the project: offered when the server keeps exports in the project. */
  const destinations: ExportDestinations | undefined = api.saveExport
    ? {
        value: destination,
        onChange: (next) => {
          rememberDestination(next)
          setDestination(next)
        },
      }
    : undefined
  /** The top right menu's places: the artboard shown, the selection, the whole file. */
  const exportScopes = (): ExportScopes => {
    const id = shownArtboard()
    const selection = editor.selection
    return {
      ...(id ? { artboard: nameOf(id) } : {}),
      ...(selection ? { element: `<${selection.node.tag}>` } : {}),
      all: files.artboards.length,
      motion: Boolean(id && hasMotion(editor.htmlOf(id))),
    }
  }

  /**
   * An artboard's header actions (on the canvas and in page mode): Animation (plays it in place),
   * the findings, Design, Keep this and Chat, then "⋯" with Export and Delete. A narrow header
   * folds those between into "⋯" too (`Fold`), where an item of the same name does the same.
   */
  const artboardActions = (id: string) => {
    const findings = project.findings?.[id]
    const focusFinding = (finding: DesignFinding) => {
      if (finding.nodeId) void editor.selectNode(id, finding.nodeId, 'path')
    }
    const fix = chat && findings ? () => askDesign(id, 'fix', findings) : undefined
    const design = chat && designCommands.length > 0
    const chatAbout = () => (host?.askInstruction ? ask(id) : sendArtboard(id))
    const folds: FoldedItem[] = [
      ...(findings?.length
        ? [
            {
              name: 'findings',
              label: findingsTitle(findings.length),
              submenu: (close: () => void) => (
                <DesignFindingsItems
                  close={close}
                  findings={findings}
                  onFix={fix}
                  onFocus={focusFinding}
                />
              ),
            },
          ]
        : []),
      ...(design
        ? [
            {
              name: 'design',
              label: 'Design',
              icon: <SparkIcon />,
              submenu: (close: () => void) => (
                <DesignMenuItems
                  close={close}
                  commands={designCommands}
                  onCommand={(command) => askDesign(id, command)}
                />
              ),
            },
          ]
        : []),
      ...(keep.canKeep(id)
        ? [
            {
              name: 'keep',
              label: editor.copy.proposals.keep,
              icon: <CheckIcon />,
              disabled: keep.busy,
              run: () => keep.ask(id),
            },
          ]
        : []),
      ...(chat ? [{ name: 'chat', label: 'Chat', icon: <CommentIcon />, run: chatAbout }] : []),
    ]
    return (
      <>
        {renderArtboardActions?.(file, id)}
        <PlayMotionButton artboardId={id} editor={editor} />
        {findings?.length ? (
          <Fold name="findings" step="first">
            <DesignFindingsButton
              findings={findings}
              onFocus={focusFinding}
              {...(fix ? { onFix: fix } : {})}
            />
          </Fold>
        ) : null}
        {design ? (
          <Fold name="design" step="last">
            <DesignMenu commands={designCommands} onCommand={(command) => askDesign(id, command)} />
          </Fold>
        ) : null}
        <Fold name="keep" step="first">
          <KeepProposalButton artboardId={id} editor={editor} state={keep} />
        </Fold>
        {chat ? (
          <Fold name="chat" step="last">
            <button
              aria-label="Chat"
              className="c4a-studio-action"
              onClick={chatAbout}
              title={
                host?.askInstruction
                  ? 'Ask the agent about this artboard'
                  : 'Add this artboard to your message'
              }
              type="button"
            >
              <CommentIcon className="c4a-action-icon" size={14} />
              <span className="c4a-action-label">Chat</span>
            </button>
          </Fold>
        ) : null}
        <ArtboardMoreMenu
          items={folds}
          name={nameOf(id)}
          motion={hasMotion(editor.htmlOf(id))}
          destinations={destinations}
          onDelete={() => remove(id)}
          onExport={(request) => runExport(request, id)}
        />
      </>
    )
  }

  // The bubble keeps its essential actions: Chat. Export (its formats) is in its ⋯ menu.
  const bubbleActions = () =>
    chat ? (
      <button
        className="c4a-bubble-button c4a-studio-bubble-chat"
        onClick={() => {
          const current = editor.selection
          if (!current) return
          if (host?.askInstruction) ask(current.artboardId, current.node.path)
          else sendElement()
        }}
        onPointerDown={(event) => event.stopPropagation()}
        title={
          host?.askInstruction
            ? 'Ask the agent about this element'
            : 'Add this element to your message'
        }
        type="button"
      >
        Chat
      </button>
    ) : null
  const bubbleMenuItems = (): BubbleMenuItem[] => [
    {
      label: 'Export',
      icon: <UploadIcon size={14} />,
      submenu: (close) => (
        <ExportMenuItems
          destinations={destinations}
          onExport={(request) => {
            close()
            runExport(request)
          }}
          scopes={{
            element: editor.selection ? `<${editor.selection.node.tag}>` : '',
            motion: Boolean(
              editor.selection && hasMotion(editor.htmlOf(editor.selection.artboardId)),
            ),
          }}
        />
      ),
    },
  ]

  const fileName = (slug: string) =>
    project.files.find((entry) => entry.slug === slug)?.name ?? slug
  const switchers: Switchers = {
    ...(projects.length > 1
      ? {
          projects: {
            items: projects.map((entry) => ({
              id: entry.key,
              label: entry.name,
              name: entry.name,
            })),
            currentId: project.key,
            onChoose: (key) => {
              if (key !== project.key) onSwitchProject(key)
            },
          },
        }
      : {}),
    files: {
      items: project.files.map((entry) => ({
        id: entry.slug,
        label: entry.name,
        name: entry.name,
      })),
      currentId: file.slug,
      ...(project.place
        ? {
            place: {
              api,
              project: project.key,
              place: project.place,
              settle: files.settle,
              refresh,
              onStatus: setStatus,
            },
          }
        : {}),
      onChoose: (slug) => {
        if (slug !== file.slug) onSwitchFile(slug)
      },
      onCreate: () =>
        attempt(async () => {
          const made = await api.createFile(project.key, {})
          onSwitchFile(made.slug)
          setStatus(`Made the file ${made.name}`)
        }, 'Could not make a file'),
      onDuplicate: (slug) =>
        attempt(async () => {
          const made = await api.createFile(project.key, { from: slug })
          onSwitchFile(made.slug)
          setStatus(`Duplicated ${fileName(slug)}`)
        }, 'Could not duplicate'),
      onRename: (slug, name) =>
        attempt(async () => {
          await api.renameFile(project.key, slug, name)
          refresh()
          setStatus(`Renamed to ${name}`)
        }, 'Could not rename'),
      onDelete: (slug) =>
        attempt(async () => {
          await api.deleteFile(project.key, slug)
          const next = project.files.find((entry) => entry.slug !== slug)
          if (slug === file.slug && next) onSwitchFile(next.slug)
          else refresh()
          setStatus(`Deleted ${fileName(slug)}`)
        }, 'Could not delete'),
    },
    artboards: {
      items: files.artboards.map((artboard) => ({
        id: artboard.id,
        label: artboard.name,
        name: nameOf(artboard.id),
      })),
      currentId:
        view.mode === 'page' ? view.page : (editor.activeArtboardId ?? files.artboards[0]?.id),
      onChoose: view.choose,
      onCreate: () =>
        attempt(async () => {
          view.follow(await files.create())
          refresh()
          setStatus('Made a new artboard')
        }, 'Could not make an artboard'),
      onDuplicate: (id) =>
        attempt(async () => {
          view.follow(await files.create({ from: id }))
          refresh()
          setStatus(`Duplicated ${nameOf(id)}`)
        }, 'Could not duplicate'),
      onRename: (id, name) =>
        attempt(async () => {
          await files.rename(id, name)
          refresh()
          setStatus(`Renamed to ${name}`)
        }, 'Could not rename'),
      onDelete: (id) =>
        attempt(async () => {
          await files.remove(id)
          refresh()
          setStatus(`Deleted ${nameOf(id)}`)
        }, 'Could not delete'),
    },
  }

  const main = useRef<HTMLElement>(null)
  // The chrome fits the Studio's width (a chat's side panel is narrow): chrome-layout.ts.
  const [mainWidth, setMainWidth] = useState(0)
  useEffect(() => {
    const element = main.current
    if (!element || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setMainWidth(Math.round(entry.contentRect.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const layout = chromeLayout(mainWidth)
  const [rightPillsLeft, setRightPillsLeft] = useState<number>()
  const room = mainWidth ? switcherRoom(mainWidth, layout, rightPillsLeft) : undefined
  const active = editor.activeArtboardId
  const playable = active ?? files.artboards[0]?.id
  rulerTarget.current = preview ? undefined : playable
  const layoutSteps = layoutHistory.current
  const canStep = (direction: 'undo' | 'redo') =>
    Boolean(layoutSteps.latest && layoutSteps[direction].length) ||
    Boolean(active && editor.documents.read(active)?.[direction].length)
  const zoomBy = (action: 'in' | 'out' | 'fit' | 'reset') => {
    const key = zoomKey(action)
    if (key) editor.handleKey(key)
  }
  // The "⋯" menu of a narrow Studio: compact rows, then Preview, Settings and Export… (a
  // submenu), so it stays short in a short panel.
  const moreItems = (
    <>
      {layout.more.includes('history') && editor.editable ? (
        <MenuRow label="History" shortcut="⌘Z">
          <MenuChip
            disabled={!canStep('undo')}
            label="Undo (⌘Z)"
            onSelect={() => {
              if (!stepLayout.current('undo') && active) editor.stepFromBar(active, 'undo')
            }}
          >
            <UndoIcon size={15} />
          </MenuChip>
          <MenuChip
            disabled={!canStep('redo')}
            label="Redo (⇧⌘Z)"
            onSelect={() => {
              if (!stepLayout.current('redo') && active) editor.stepFromBar(active, 'redo')
            }}
          >
            <RedoIcon size={15} />
          </MenuChip>
        </MenuRow>
      ) : null}
      {/* The canvas's zoom pill is left out of a one-pill Studio. */}
      {layout.more.includes('zoom') ? (
        <MenuRow label="Zoom" title={<ZoomValue camera={editor.camera} />}>
          <MenuChip label={`${copy.zoomOut} (⌘−)`} onSelect={() => zoomBy('out')}>
            <MinusIcon size={14} />
          </MenuChip>
          <MenuChip label={`${copy.zoomIn} (⌘+)`} onSelect={() => zoomBy('in')}>
            <PlusIcon size={14} />
          </MenuChip>
          <MenuChip label={`${copy.zoomFit} (⇧1)`} onSelect={() => zoomBy('fit')}>
            <FitIcon size={14} />
          </MenuChip>
          <MenuChip label="Zoom to 100% (⇧0)" onSelect={() => zoomBy('reset')}>
            1:1
          </MenuChip>
        </MenuRow>
      ) : null}
      {layout.more.includes('view') ? (
        <MenuRow label="View" shortcut="⇧2">
          <MenuChip
            label="Canvas: every artboard"
            onSelect={() => view.setMode('canvas')}
            pressed={view.mode === 'canvas'}
          >
            <GridIcon size={15} />
          </MenuChip>
          <MenuChip
            label="Page: one at a time"
            onSelect={() => view.setMode('page')}
            pressed={view.mode === 'page'}
          >
            <SquareIcon size={15} />
          </MenuChip>
        </MenuRow>
      ) : null}
      {layout.more.some((item) => item === 'history' || item === 'zoom' || item === 'view') ? (
        <MenuSeparator />
      ) : null}
      <MenuItem
        disabled={!playable}
        icon={<PlayIcon />}
        onSelect={() => {
          exportMenu.setOpen(false)
          if (playable) openPreview(playable)
        }}
      >
        {copy.play}
      </MenuItem>
      <MenuItem
        checked={panel === 'settings'}
        disabled={!active}
        icon={<SlidersIcon />}
        onSelect={() => {
          exportMenu.setOpen(false)
          setPanel((current) => (current === 'settings' ? null : 'settings'))
        }}
      >
        {copy.settings}
      </MenuItem>
    </>
  )
  const moreExport = (
    <ExportMenuItems
      destinations={destinations}
      onExport={(request) => {
        exportMenu.setOpen(false)
        runExport(request)
      }}
      recent={recentExports()}
      scopes={exportScopes()}
    />
  )

  // Sharing: only with a server that does it.
  const sharing: ShareProps | undefined =
    project.share && api.share
      ? {
          api,
          host,
          file: file.key,
          share: project.share,
          artboards: project.artboards,
          active,
          settle: files.settle,
          refresh,
          onStatus: setStatus,
        }
      : undefined

  const activeArtboard = files.artboards.find((artboard) => artboard.id === active)
  const previewIndex = files.artboards.findIndex((artboard) => artboard.id === preview)
  const previewArtboard = files.artboards[previewIndex]
  const page = view.mode === 'page' ? view.page : undefined
  // Empty once the state lists none: not while the artboards of a full file load.
  const empty = !files.artboards.length && !project.artboards.length
  const showPresence = Boolean(api.activity) || Boolean(url)
  const shownId = page ?? activeArtboard?.id
  const shownName = files.artboards.find((artboard) => artboard.id === shownId)?.name
  const viewChange = useRef(onViewChange)
  viewChange.current = onViewChange
  useEffect(() => {
    viewChange.current?.({
      project: project.key,
      file: { key: file.key, slug: file.slug, name: file.name },
      ...(shownId && shownName ? { artboard: { id: shownId, name: shownName } } : {}),
      agent: agent.status,
      ...(agent.error ? { agentError: agent.error } : {}),
    })
  }, [project.key, file.key, file.slug, file.name, shownId, shownName, agent.status, agent.error])

  return (
    <CanvasHostProvider {...canvasHost} assistant={assistant}>
      <div className="c4a-root c4a-studio">
        <main
          className="c4a-studio-main"
          data-one-pill={layout.onePill ? '' : undefined}
          data-view={view.mode}
          ref={main}
        >
          {empty ? <p className="c4a-studio-hint">{EMPTY_HINT}</p> : null}
          <ArtboardCanvas
            background="dots"
            canvasId={file.key}
            stills={stills}
            {...(stillStore ? { stillStore } : {})}
            commentsPanelOpen={panel === 'comments'}
            editor={editor}
            onOpenProperties={() => {
              setPanel('settings')
              setPropertiesRequest((count) => count + 1)
            }}
            {...(layout.more.length
              ? {}
              : {
                  onOpenSettings: (id: string) => {
                    editor.selectArtboard(id)
                    setPanel((current) => (current === 'settings' ? null : 'settings'))
                  },
                  onPlay: (id: string) => openPreview(id),
                })}
            onResponsive={(id) => openPreview(id, 'ruler')}
            onToggleCommentsPanel={() =>
              setPanel((current) => (current === 'comments' ? null : 'comments'))
            }
            renderArtboardActions={artboardActions}
            {...(files.arrange && editor.editable ? { onArrange: arrangeArtboards } : {})}
            {...(api.captionArtboard && editor.editable ? { onCaption: captionArtboard } : {})}
            {...(api.syncScreen ? { onScreenSynced: syncScreen } : {})}
            {...(host ? { onScreenUpdate: updateScreen } : {})}
            {...(screenWaits && updatingScreen ? { screenUpdating: updatingScreen.ids } : {})}
            {...(chatPrompt ? { prompt: chatPrompt } : {})}
            settingsOpen={panel === 'settings'}
            toolbarExtras={
              editor.editable ? (
                <InsertButton
                  disabled={!files.artboards.length}
                  editor={editor}
                  state={insertPanel}
                />
              ) : null
            }
            toolbarHistory="none"
            viewBar={layout.onePill ? 'none' : 'show'}
            {...(page ? { page } : {})}
            renderBubbleActions={bubbleActions}
            renderBubbleMenuItems={bubbleMenuItems}
            commentSettled={(comment) => assistantSettled(comment, activity, now)}
          />
          <InsertPanel
            editor={editor}
            groupNotes={groupNotes}
            onStatus={setStatus}
            state={insertPanel}
          />
          {showPresence ? (
            <AgentPresenceLayer
              activity={activity}
              agentName={agentName}
              editor={editor}
              file={file.slug}
              onOtherFile={onOtherFile}
              {...(api.stop
                ? {
                    onStop: () =>
                      void api
                        .stop?.(project.key)
                        .catch((cause) => setStatus(`Could not stop the agent: ${message(cause)}`)),
                  }
                : {})}
              {...(submittedAt ? { submittedAt } : {})}
            />
          ) : null}
          {page ? (
            <PageHeader
              actions={artboardActions(page)}
              count={files.artboards.length}
              onBack={() => view.setMode('canvas')}
              onStep={view.step}
              onToggleSettings={() => {
                editor.selectArtboard(page)
                setPanel((current) => (current === 'settings' ? null : 'settings'))
              }}
              onViewport={editor.setViewport}
              settingsOpen={panel === 'settings'}
              switchers={switchers}
              viewport={editor.viewport}
            />
          ) : files.artboards.length ? (
            <CanvasPill
              maxWidth={room}
              viewToggle={!layout.more.includes('view')}
              more={
                layout.onePill ? (
                  <MoreMenu
                    exportItems={moreExport}
                    shareItems={sharing ? <SharePanel {...sharing} /> : undefined}
                    folder={project.directory}
                    items={moreItems}
                    menu={exportMenu}
                    status={agent.status}
                  />
                ) : undefined
              }
              mode={view.mode}
              onModeChange={view.setMode}
              switchers={switchers}
            />
          ) : empty ? (
            <EmptyPill
              folder={project.directory}
              maxWidth={room}
              status={agent.status}
              switchers={switchers}
            />
          ) : null}
          {files.artboards.length && !layout.onePill ? (
            <ActionsPill
              exportMenu={
                <ExportMenu
                  destinations={destinations}
                  menu={exportMenu}
                  onExport={runExport}
                  recent={recentExports()}
                  scopes={exportScopes()}
                  trigger="pill"
                />
              }
              shareMenu={sharing ? <ShareMenu {...sharing} menu={shareMenu} /> : undefined}
              folder={project.directory}
              history={
                editor.editable
                  ? {
                      canUndo: canStep('undo'),
                      canRedo: canStep('redo'),
                      onStep: (direction) => {
                        if (!stepLayout.current(direction) && active) {
                          editor.stepFromBar(active, direction)
                        }
                      },
                    }
                  : null
              }
              main={main}
              more={
                layout.more.length && !layout.onePill
                  ? {
                      menu: exportMenu,
                      items: moreItems,
                      exportItems: moreExport,
                      ...(sharing ? { shareItems: <SharePanel {...sharing} /> } : {}),
                    }
                  : undefined
              }
              onLeftChange={setRightPillsLeft}
              sidePanel={panel}
              status={agent.status}
            />
          ) : null}
          {update ? (
            <UpdateNotice
              host={host}
              onDismiss={() => onDismissUpdate(update.latest)}
              onStatus={setStatus}
              update={update}
            />
          ) : null}
          <StatusLine at={status?.at} sticky={files.error} text={status?.value} />
          {keep.dialog}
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
              initialView={previewView}
              initialViewport={editor.viewport}
              name={previewArtboard.name}
              onClose={() => {
                setPreview(undefined)
                // Back on the canvas, at the artboard the preview ended on.
                if (previewArtboard.id !== playable) view.choose(previewArtboard.id)
              }}
              pages={{
                index: previewIndex,
                count: files.artboards.length,
                onStep: (by) => {
                  const count = files.artboards.length
                  setPreview(files.artboards[(previewIndex + by + count) % count]?.id)
                },
              }}
              {...(previewArtboard.width ? { width: previewArtboard.width } : {})}
            />
          ) : null}
        </main>
      </div>
    </CanvasHostProvider>
  )
}

/** The zoom in %. On its own, so a zoom does not render the whole Studio on every frame. */
function ZoomValue({ camera }: { camera: CanvasEditor['camera'] }) {
  const [zoom, setZoom] = useState(() => camera.get()?.zoom ?? 1)
  useEffect(() => camera.subscribe((next) => setZoom(next.zoom)), [camera])
  return <span className="c4a-studio-menu-row-value">{Math.round(zoom * 100)}%</span>
}
