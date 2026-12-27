import {
  type CSSProperties,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ArrangeMove } from '../../agent/arrange.js'
import { isPhone, PLATFORM_NAMES, screenStatus, screensOf } from '../../agent/screens.js'
import { contentVersion } from '../../agent/version.js'
import type { ArtboardNode, ArtboardRect } from '../../protocol.js'
import {
  CommentComposer,
  CommentThread,
  CommentToolSlot,
  PromptComposer,
} from '../comments/comments.js'
import { artboardPromptTarget } from '../comments/prompt-placement.js'
import { DrawLayer, PenOptions } from '../draw/draw-tool.js'
import type { CanvasEditor, CanvasKeyInput, CanvasSelection } from '../editor/use-canvas-editor.js'
import { ArtboardFrame } from '../frame/artboard-frame.js'
import { DEVICE_SIDE, deviceTop } from '../frame/device.js'
import { useDismissOnCanvasFocus } from '../frame/dismiss-on-canvas-focus.js'
import { CANVAS_VIEWPORT_ATTRIBUTE } from '../frame/keep-inside.js'
import { artboardHeight, artboardWidth } from '../frame/viewport.js'
import {
  ChevronDownIcon,
  FitIcon,
  HandIcon,
  MinusIcon,
  MonitorIcon,
  PenIcon,
  PhoneIcon,
  PlayIcon,
  PlusIcon,
  PointerIcon,
  RedoIcon,
  SlidersIcon,
  UndoIcon,
  WidthIcon,
} from '../icons.js'
import { insertableLabel } from '../insert/insertables.js'
import { ColorFieldContext } from '../inspector/color-picker.js'
import { layerName } from '../layers/layer-names.js'
import {
  isOverlayEvent,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  usePopover,
} from '../popover.js'
import { type BubbleMenuItem, SelectionBubble } from '../selection/selection-bubble.js'
import { useCanvasTooltips } from '../tooltip/use-canvas-tooltips.js'
import type { CanvasArtboard, CanvasComment, CanvasViewport } from '../types.js'
import { ARRANGE_HINT_LIMIT, arrangeHintCount, saveArrangeHintCount } from './arrange-hint.js'
import { attachCamera, type CanvasCamera, dotTile, emitCamera } from './camera.js'
import {
  type CameraHold,
  FIT,
  type FitOptions,
  gridFitHeight,
  panHold,
  pinHold,
  resolveCamera,
} from './camera-fit.js'
import { type DockWidths, dockLevel } from './dock.js'
import { type DropTarget, dropTarget } from './drop-target.js'
import { gridPlaces } from './grid.js'
import { pageBackground } from './page-background.js'
import { liveArtboards, nextZoomedOut, onScreen } from './residency.js'
import { panToReveal } from './reveal.js'
import { fillCopy, SCREEN_BAR, ScreenFrame } from './screen-frame.js'
import { holdDrawer } from './still-drawer.js'
import type { StillStore } from './still-store.js'
import {
  type StillSource,
  sameStillSource,
  stillWidthFor,
  useArtboardStills,
} from './use-artboard-stills.js'
import { useTouchCamera } from './use-touch-camera.js'
import { WorldItem } from './world-item.js'

const ZOOM_MIN = 0.05
const ZOOM_MAX = 4
const ZOOM_STEP = 1.25
const ZOOM_PRESETS = [0.25, 0.5, 1, 2] as const
const GAP = 64
/**
 * Between an artboard and the one under it in its column: room for the header of the one under
 * (its name, about 30 screen px tall at any zoom; the actions wrap above it only when the header is
 * narrow, on hover or selection). 480 world px keep the name line clear of the artboard above down
 * to about 6% zoom (30 / 480), around the floor of a fit (`ZOOM_MIN` is 5%): a fit of a grid only
 * goes lower in a panel narrower than the grid by over twenty times. At 100% it reads as a clear
 * break between rows, as the old row gap did.
 */
const ROW_GAP = 480
/** World px of the lowest artboard a fit of a stacked grid shows (about a first screen). */
const FIT_ROW_HEIGHT = 800
const PADDING = 32
/** Room above the artboards for their header (screen px). */
const HEADER_SPACE = 36
/** More room above them when an artboard has a caption: its two lines. */
const CAPTION_SPACE = 40
/** The headers of a screen's artboards, under its bar. */
const SCREEN_HEADER = 32
/** Room above the headers, below the view bar at the top right. */
const TOP_INSET = 56
/** Room at the bottom for the toolbar when bringing an element into view. */
const REVEAL_BOTTOM = 96
/** Room at the sides when bringing an element into view. */
const REVEAL_SIDE = 24
/** How far (screen px) the pointer goes on an artboard's name before it drags the artboard. */
const ARRANGE_THRESHOLD = 4
/** Near the canvas's edge (screen px), a drag pans the canvas, up to this many px per frame. */
const EDGE_PAN = 40
const EDGE_PAN_SPEED = 14
/** Pixels per line when the wheel scrolls by lines (`deltaMode` 1). */
const LINE_HEIGHT = 16
/** The comment-mode cursor outside the artboards (inside, the bridge sets the same). */
const COMMENT_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><path d="M3 25V13C3 7.5 7.5 3 13 3h2c5.5 0 10 4.5 10 10s-4.5 10-10 10H5z" fill="#2563eb" stroke="white" stroke-width="2" stroke-linejoin="round"/></svg>',
)}") 3 25, crosshair`

/**
 * Last measured height of each artboard per screen, beyond the current load: reloaded while
 * asleep (no bridge to measure) or with the canvas reopened, it keeps its height instead of
 * falling back to the screen height. Keyed by canvas id; without one, nothing is kept.
 */
const KNOWN_HEIGHTS = new Map<string, number>()

const NO_ARTBOARDS: ReadonlySet<string> = new Set()
/** The camera has stopped when it did not move for this long. */
const CAMERA_REST_MS = 180

function knownHeightKey(canvasId: string | undefined, artboardId: string, viewport: string) {
  return canvasId ? `${canvasId}:${artboardId}:${viewport}` : undefined
}

/** Whether the canvas draws the devices, as this browser last chose. */
const DEVICES_KEY = 'c4a-devices'
function readDevices(): boolean {
  try {
    return window.localStorage.getItem(DEVICES_KEY) !== 'off'
  } catch {
    return true
  }
}
function saveDevices(on: boolean) {
  try {
    window.localStorage.setItem(DEVICES_KEY, on ? 'on' : 'off')
  } catch {}
}

type BoxSize = { width: number; height: number }

function clampZoom(zoom: number) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom))
}

/** The width a flex row would take with nothing capped: its items, gaps, padding and border. */
function naturalWidth(element: HTMLElement): number {
  const style = getComputedStyle(element)
  const items = [...element.children] as HTMLElement[]
  const px = (value: string) => Number.parseFloat(value) || 0
  const content = items.reduce((sum, item) => {
    const itemStyle = getComputedStyle(item)
    return (
      sum +
      item.getBoundingClientRect().width +
      px(itemStyle.marginLeft) +
      px(itemStyle.marginRight)
    )
  }, 0)
  const gaps = px(style.columnGap) * Math.max(0, items.length - 1)
  const box =
    px(style.paddingLeft) +
    px(style.paddingRight) +
    px(style.borderLeftWidth) +
    px(style.borderRightWidth)
  return Math.ceil(content + gaps + box)
}

/** Fits an artboard's width at the top (of its row), refitted as the canvas changes size. */
function spanHold(item: { left: number; top: number; width: number }): CameraHold {
  return {
    kind: 'span',
    span: { left: item.left, width: item.width },
    offset: { x: 0, y: item.top },
  }
}

/** How the camera fits the canvas (`camera-fit.ts`), below `top` px of bars. */
function fitOptions(top: number, headerSpace: number): FitOptions {
  return { padding: PADDING, top: top + headerSpace, minZoom: ZOOM_MIN, maxZoom: ZOOM_MAX }
}

/**
 * A field for one message to a host's chat, below an element (`node`) or the top of an artboard.
 * One at a time: a comment being written or a thread opening closes it (`onCancel`), and Escape
 * on the canvas closes it before anything else.
 */
export type CanvasPrompt = {
  artboardId: string
  node?: Pick<ArtboardNode, 'path' | 'tag' | 'id' | 'marker' | 'text' | 'rect'>
  /** Changes when the host opens it again on the same target: the field takes the focus back. */
  request?: unknown
  placeholder: string
  /** The text typed, never empty. */
  onSubmit: (text: string) => void
  onCancel: () => void
}

export type ArtboardCanvasProps = {
  editor: CanvasEditor
  /**
   * Id of this canvas (a document, a project): scopes the tab cache of stills and heights, so
   * reopening it shows the stills at once. Without it nothing is cached.
   */
  canvasId?: string
  /** Artboards that never sleep (always an iframe), at any zoom. */
  alwaysLive?: readonly string[]
  /**
   * Images of the artboards off screen or zoomed out (`blob:` URLs), so only a few stay live.
   * Default `true`; `false` keeps every artboard live, for a page whose policy blocks `blob:`
   * images (some MCP App hosts).
   */
  stills?: boolean
  /**
   * Keeps the stills beyond this page (a server's disk), so a canvas opened again shows them at
   * once. Needs {@link canvasId}. Keep it stable.
   */
  stillStore?: StillStore
  /** The Preview button (top right); absent = no button. */
  onPlay?: (artboardId: string) => void
  /** Shows a tool that opens the artboard at other widths (`PrototypeView`'s ruler). */
  onResponsive?: (artboardId: string) => void
  /** The Settings button (top right and on each artboard header); absent = no button. */
  onOpenSettings?: (artboardId: string) => void
  /** Whether the settings panel is open (the button shows pressed). */
  settingsOpen?: boolean
  /** The "All comments" panel is open (the comment menu shows it checked). */
  commentsPanelOpen?: boolean
  onToggleCommentsPanel?: () => void
  /** More buttons in the bottom toolbar, after undo/redo. */
  toolbarExtras?: ReactNode
  /**
   * Where undo and redo go: `toolbar` (default) in the bottom toolbar, `none` to leave them out
   * (the host draws its own with `editor.stepFromBar`; the keys keep working).
   */
  toolbarHistory?: 'toolbar' | 'none'
  /**
   * Room at the top of the canvas for the bars over it, in px: the artboards start below it and
   * an element brought into view stays under it. Default 56 (one row of bars).
   */
  topInset?: number
  /**
   * `none` leaves out the zoom pill at the top right (a host that puts the zoom in a menu of its
   * own, with `editor.camera`); the zoom keys keep working. Default `show`.
   */
  viewBar?: 'show' | 'none'
  /**
   * The pointer entered or left a resize handle (the handle's hover fill changes): for hosts that
   * must ask their window to redraw.
   */
  onHandleHover?: (hovering: boolean) => void
  /** Host actions in the selected element's bubble (see {@link SelectionBubbleProps.actions}). */
  renderBubbleActions?: (selection: CanvasSelection) => ReactNode
  /**
   * Whether the assistant is done with a comment it did not answer (its turn ended): the thread
   * stops saying it is working on it. Default: it works until it replies.
   */
  commentSettled?: (comment: CanvasComment) => boolean
  /** Host entries of the bubble's ⋯ menu (see {@link SelectionBubbleProps.menuItems}). */
  renderBubbleMenuItems?: (selection: CanvasSelection) => readonly BubbleMenuItem[]
  /** Header buttons per artboard (after Settings). */
  renderArtboardActions?: (artboardId: string) => ReactNode
  /** The host's message field, open (see {@link CanvasPrompt}). */
  prompt?: CanvasPrompt
  /** A request to open an artboard's properties (from the bubble). */
  onOpenProperties?: (artboardId: string) => void
  /**
   * Page mode: only this artboard is on the canvas, its width fitted at the top. The others keep
   * their documents and undo history in the editor (only their frames go away). Fit (⇧1) fits the
   * page. Absent or an unknown id: every artboard.
   */
  page?: string
  /**
   * Moving an artboard by dragging its name (a click still selects it, a double click focuses
   * it): the moves, as `canvas_arrange` takes them, for the place it is dropped on (between two
   * artboards of a row, below or above one, an empty cell). The host saves them; the canvas shows
   * the new layout once its artboards' `row` and `column` change. Absent: no drag.
   */
  onArrange?: (moves: ArrangeMove[], artboardId: string) => void
  /**
   * A person changed an artboard's caption (`''` removes it): the host saves it and gives the
   * artboard back with it. Absent: captions only show.
   */
  onCaption?: (artboardId: string, caption: string) => void
  /**
   * The versions of a screen (artboards with the same `screen`, one per platform): asks the agent
   * to bring `targets` up to date with `base`. Absent: no such entries.
   */
  onScreenUpdate?: (targets: string[], base: string) => void
  /** A person says the versions of a screen agree as they are (`id`: any of them). */
  onScreenSynced?: (id: string) => void
  /** Ids of the artboards the agent is bringing up to date. */
  screenUpdating?: readonly string[]
  /** The canvas background: `dots` draws a dot grid that follows the camera. Default `none`. */
  background?: 'none' | 'dots'
  className?: string
}

/**
 * The artboards side by side on a canvas with pan and zoom, each in its own isolated iframe with
 * the bridge. Pan with the wheel/trackpad, Space or the hand, or by dragging the background; zoom
 * with a pinch, ⌘/Ctrl + wheel or the zoom menu (in/out, fit, 25/50/100/200%, desktop/mobile).
 * Only the artboard in use and the ones on screen have an iframe; the others (and every one below
 * 45% zoom) show the still their bridge rendered, and clicking one wakes it.
 */
export function ArtboardCanvas({
  editor,
  canvasId,
  alwaysLive,
  stills: stillsOn = true,
  stillStore,
  onPlay,
  onResponsive,
  onOpenSettings,
  settingsOpen = false,
  commentsPanelOpen = false,
  onToggleCommentsPanel,
  toolbarExtras,
  toolbarHistory = 'toolbar',
  topInset = TOP_INSET,
  viewBar = 'show',
  renderBubbleActions,
  renderBubbleMenuItems,
  commentSettled,
  onHandleHover,
  renderArtboardActions,
  prompt,
  onOpenProperties,
  page,
  onArrange,
  onCaption,
  onScreenUpdate,
  onScreenSynced,
  screenUpdating,
  background = 'none',
  className,
}: ArtboardCanvasProps) {
  useDismissOnCanvasFocus()
  const {
    artboards,
    copy: t,
    viewport,
    selection,
    hover,
    drop,
    heights,
    loads,
    documents,
    commentDraft,
    thread,
    threadComment,
    panMode,
    commentMode,
    insertMode,
    drawMode,
    canvasRef: viewportBox,
    rootRef: root,
    handles,
  } = editor
  const [box, setBox] = useState<BoxSize>({ width: 0, height: 0 })
  // `null` = follows the box (zoom to fit); a manual camera starts at the first gesture.
  // The camera: fitted until the person moves it (`camera-fit.ts`).
  const [hold, setHold] = useState<CameraHold>(FIT)
  const [panning, setPanning] = useState(false)

  useEffect(() => {
    const element = viewportBox.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setBox({ width: entry.contentRect.width, height: entry.contentRect.height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [viewportBox])

  const pageArtboard = page ? artboards.find((artboard) => artboard.id === page) : undefined
  const shownArtboards = useMemo(
    () => (pageArtboard ? [pageArtboard] : artboards),
    [pageArtboard, artboards],
  )
  const screens = useMemo(
    () =>
      screensOf(shownArtboards).map((screen) => ({
        ...screen,
        status: screenStatus(
          screen.members.map((artboard) => ({
            ...artboard,
            version: contentVersion(artboard.html),
          })),
        ),
      })),
    [shownArtboards],
  )
  // The mobile screen size makes every artboard a phone's width: a window would not be one.
  const [devicesOn, setDevicesOn] = useState(readDevices)
  const deviceOf = useCallback(
    (artboard: CanvasArtboard) =>
      devicesOn && artboard.platform && (viewport === 'desktop' || isPhone(artboard.platform))
        ? artboard.platform
        : undefined,
    [devicesOn, viewport],
  )
  const headerSpace =
    HEADER_SPACE +
    (shownArtboards.some((artboard) => artboard.caption) ? CAPTION_SPACE : 0) +
    (screens.length ? SCREEN_BAR : 0) +
    Math.max(
      0,
      ...shownArtboards.map((artboard) => {
        const device = deviceOf(artboard)
        return device ? deviceTop(device) : 0
      }),
    )
  // The designs that proposals on this canvas start from.
  const currentIds = useMemo(
    () => new Set(artboards.flatMap((artboard) => artboard.basedOn ?? [])),
    [artboards],
  )
  // Heights that came with the store's stills (in `KNOWN_HEIGHTS`): the layout reads them again.
  const [storedHeights, setStoredHeights] = useState(0)
  const layout = useMemo(() => {
    void documents.revision
    void storedHeights
    const sized = shownArtboards.map((artboard) => {
      const entry = documents.read(artboard.id)
      const frameHtml = entry?.frameHtml ?? artboard.html
      const frameKey = entry?.frameKey ?? 0
      const known = knownHeightKey(canvasId, artboard.id, viewport)
      const current =
        heights[artboard.id]?.key === frameKey ? heights[artboard.id]?.height : undefined
      // 0 is the `ready` before style sheets load; the real measure comes with `size`.
      const measured = current || (known ? KNOWN_HEIGHTS.get(known) : undefined)
      const width = artboardWidth(artboard.width, viewport)
      const item = {
        artboard,
        frameHtml,
        frameKey,
        width,
        /** Height measured in this load: only with it can a still be rendered. */
        measured: current,
        /** This load's or the last known one (checks a cached still). */
        lastHeight: measured,
        height: artboardHeight(artboard.height, measured, viewport),
      }
      return item
    })
    const places = gridPlaces(
      sized.map((item) => ({
        id: item.artboard.id,
        ...(item.artboard.row ? { row: item.artboard.row } : {}),
        ...(item.artboard.column ? { column: item.artboard.column } : {}),
        ...(item.artboard.platform ? { platform: item.artboard.platform } : {}),
        ...(item.artboard.screen ? { screen: item.artboard.screen } : {}),
        width: item.width,
        height: item.height,
      })),
      GAP,
      ROW_GAP,
    )
    return sized.map((item) => ({
      ...item,
      ...(places.get(item.artboard.id) ?? { left: 0, top: 0 }),
    }))
  }, [shownArtboards, viewport, heights, documents, canvasId, storedHeights])
  useEffect(() => {
    for (const item of layout) {
      const known = knownHeightKey(canvasId, item.artboard.id, viewport)
      if (known && item.measured) KNOWN_HEIGHTS.set(known, item.measured)
    }
  }, [layout, canvasId, viewport])

  const worldWidth = layout.reduce((right, item) => Math.max(right, item.left + item.width), 0)
  const worldHeight = layout.reduce((bottom, item) => Math.max(bottom, item.top + item.height), 0)
  // With artboards stacked under others, a fit shows the top of every one (the first screen of the
  // lowest); one row fits its width, and tall pages scroll as before.
  const fitHeight = gridFitHeight(layout, FIT_ROW_HEIGHT)
  const fitWorld = useMemo(
    () => ({ width: worldWidth, height: worldHeight, ...(fitHeight ? { fitHeight } : {}) }),
    [worldWidth, worldHeight, fitHeight],
  )
  const camera = useMemo(
    () => resolveCamera(hold, box, fitWorld, fitOptions(topInset, headerSpace)),
    [hold, box, fitWorld, topInset, headerSpace],
  )
  const cameraRef = useRef(camera)
  cameraRef.current = camera

  // A new page starts fitted.
  const pageId = pageArtboard?.id
  const [cameraPage, setCameraPage] = useState(pageId)
  if (cameraPage !== pageId) {
    setCameraPage(pageId)
    setHold(FIT)
  }

  const updateCamera = useCallback(
    (change: (current: CanvasCamera) => CanvasCamera) =>
      setHold(() => ({ kind: 'user', camera: change(cameraRef.current) })),
    [],
  )
  const zoomAt = useCallback(
    (factor: number, at?: { x: number; y: number }) =>
      updateCamera((current) => {
        const zoom = clampZoom(current.zoom * factor)
        // Without a pointer (menu, keys): the middle of the canvas, at the artboards' top line, so
        // their headers stay in view.
        const point = at ?? { x: box.width / 2, y: topInset + headerSpace }
        const ratio = zoom / current.zoom
        return {
          zoom,
          x: point.x - (point.x - current.x) * ratio,
          y: point.y - (point.y - current.y) * ratio,
        }
      }),
    [updateCamera, box.width, topInset, headerSpace],
  )
  const focusArtboard = useCallback(
    (artboardId: string) => {
      const item = layout.find((entry) => entry.artboard.id === artboardId)
      if (item) setHold(spanHold(item))
      editor.selectArtboard(artboardId)
    },
    [layout, editor.selectArtboard],
  )

  const boxRef = useRef(box)
  boxRef.current = box
  const layoutRef = useRef(layout)
  layoutRef.current = layout
  const fitWorldRef = useRef(fitWorld)
  fitWorldRef.current = fitWorld
  useEffect(
    () =>
      attachCamera(editor.camera, {
        get: () => cameraRef.current,
        set: (next) => setHold({ kind: 'user', camera: { ...next, zoom: clampZoom(next.zoom) } }),
        panBy: (dx, dy) =>
          setHold((current) =>
            panHold(current, dx, dy, cameraRef.current.zoom, fitWorldRef.current),
          ),
        zoomAt,
        fit: () => setHold(FIT),
        pin: () => setHold((current) => pinHold(current, fitWorldRef.current)),
        focusArtboard: (artboardId) => {
          const item = layoutRef.current.find((entry) => entry.artboard.id === artboardId)
          if (item) setHold(spanHold(item))
        },
        artboardRect: (artboardId) => {
          const item = layoutRef.current.find((entry) => entry.artboard.id === artboardId)
          return item
            ? { x: item.left, y: item.top, width: item.width, height: item.height }
            : undefined
        },
        size: () => boxRef.current,
        element: () => viewportBox.current,
      }),
    [editor.camera, zoomAt, viewportBox],
  )
  useEffect(() => {
    emitCamera(editor.camera, camera)
  }, [editor.camera, camera])

  const wheel = useCallback(
    (
      input: { deltaX: number; deltaY: number; deltaMode: number; zoom: boolean; shift: boolean },
      at: { x: number; y: number },
    ) => {
      const unit = input.deltaMode === 1 ? LINE_HEIGHT : input.deltaMode === 2 ? box.height : 1
      const deltaX = input.deltaX * unit
      const deltaY = input.deltaY * unit
      if (input.zoom) {
        zoomAt(Math.exp(-deltaY * 0.01), at)
        return
      }
      updateCamera((current) => ({
        ...current,
        x: current.x - (input.shift ? deltaY : deltaX),
        y: current.y - (input.shift ? 0 : deltaY),
      }))
    },
    [box.height, zoomAt, updateCamera],
  )

  // The wheel and pinch (ctrl+wheel on a trackpad) outside the artboards; inside, the bridge
  // forwards them.
  useEffect(() => {
    const element = viewportBox.current
    if (!element) return
    function onWheel(event: WheelEvent) {
      if (isOverlayEvent(event)) return
      event.preventDefault()
      const rect = element?.getBoundingClientRect()
      if (!rect) return
      wheel(
        {
          deltaX: event.deltaX,
          deltaY: event.deltaY,
          deltaMode: event.deltaMode,
          zoom: event.ctrlKey || event.metaKey,
          shift: event.shiftKey,
        },
        { x: event.clientX - rect.left, y: event.clientY - rect.top },
      )
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [wheel, viewportBox])

  /**
   * Brings an element chosen outside the artboard into view, at the same zoom: only when it is
   * not mostly on screen, and by the least move (`panToReveal`).
   */
  const reveal = useCallback(
    (artboardId: string, rect: ArtboardRect) => {
      const frame = layout.find((entry) => entry.artboard.id === artboardId)
      if (!frame || !box.width) return
      const { x, y, zoom } = cameraRef.current
      const pan = panToReveal(
        {
          x: x + (frame.left + rect.x) * zoom,
          y: y + (frame.top + rect.y) * zoom,
          width: rect.width * zoom,
          height: rect.height * zoom,
        },
        {
          left: REVEAL_SIDE,
          top: topInset,
          right: box.width - REVEAL_SIDE,
          bottom: box.height - REVEAL_BOTTOM,
        },
      )
      if (!pan) return
      setHold((current) => panHold(current, -pan.x, -pan.y, zoom, fitWorldRef.current))
    },
    [layout, box, topInset],
  )

  // Zoom keys and the bridge's wheel go through the editor.
  useEffect(() => {
    const extensions = editor.extensions.current
    extensions.onKey = (input: CanvasKeyInput) => {
      const mod = input.meta || input.ctrl
      const key = input.key.toLowerCase()
      if (mod && (key === '=' || key === '+')) {
        zoomAt(ZOOM_STEP)
        return true
      }
      if (mod && key === '-') {
        zoomAt(1 / ZOOM_STEP)
        return true
      }
      if (input.shift && input.code === 'Digit1') {
        setHold(FIT)
        return true
      }
      if (input.shift && input.code === 'Digit0') {
        updateCamera((current) => ({ ...current, zoom: 1 }))
        return true
      }
      return false
    }
    extensions.onWheel = (artboardId, event) => {
      const iframe = handles.current.get(artboardId)?.frame.current
      const frameRect = iframe?.getBoundingClientRect()
      const boxRect = viewportBox.current?.getBoundingClientRect()
      if (!frameRect || !boxRect) return
      const zoom = cameraRef.current.zoom
      wheel(event, {
        x: frameRect.left + event.x * zoom - boxRect.left,
        y: frameRect.top + event.y * zoom - boxRect.top,
      })
    }
    extensions.reveal = reveal
    return () => {
      extensions.onKey = undefined
      extensions.onWheel = undefined
      extensions.reveal = undefined
    }
  }, [editor.extensions, zoomAt, updateCamera, wheel, reveal, handles, viewportBox])

  const { send } = editor
  // A tap on a still wakes the artboard, and reaches the page once it loads.
  const tapOnLoad = useRef<{ artboardId: string; x: number; y: number } | undefined>(undefined)
  const tapArtboard = useCallback(
    (artboardId: string, page: Element, at: { x: number; y: number }) => {
      const rect = page.getBoundingClientRect()
      const { zoom } = cameraRef.current
      const point = { x: (at.x - rect.left) / zoom, y: (at.y - rect.top) / zoom }
      if (handles.current.get(artboardId)?.frame.current) {
        void send(artboardId, { type: 'tap', ...point })
        return
      }
      tapOnLoad.current = { artboardId, ...point }
      setAwake(artboardId)
      editor.selectArtboard(artboardId)
    },
    [handles, send, editor.selectArtboard],
  )
  useEffect(() => {
    const tap = tapOnLoad.current
    if (!tap || !loads[tap.artboardId] || !handles.current.get(tap.artboardId)?.frame.current)
      return
    tapOnLoad.current = undefined
    void send(tap.artboardId, { type: 'tap', x: tap.x, y: tap.y })
  }, [loads, handles, send])
  const readCamera = useCallback(() => cameraRef.current, [])
  const writeCamera = useCallback((next: CanvasCamera) => updateCamera(() => next), [updateCamera])
  const touch = useTouchCamera({
    enabled: !editor.editable,
    element: viewportBox,
    get: readCamera,
    set: writeCamera,
    clamp: clampZoom,
    onTap: tapArtboard,
  })

  // Pan (the hand, Space, or dragging the background): a drag layer covers the artboards.
  const dragFrom = useRef<{ x: number; y: number } | null>(null)
  const startPan = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 && event.button !== 1) return
      if (touch.on && event.pointerType === 'touch') return
      event.currentTarget.setPointerCapture(event.pointerId)
      dragFrom.current = { x: event.clientX, y: event.clientY }
      setPanning(true)
    },
    [touch.on],
  )
  const movePan = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const from = dragFrom.current
      if (!from) return
      dragFrom.current = { x: event.clientX, y: event.clientY }
      updateCamera((current) => ({
        ...current,
        x: current.x + event.clientX - from.x,
        y: current.y + event.clientY - from.y,
      }))
    },
    [updateCamera],
  )
  const endPan = useCallback(() => {
    dragFrom.current = null
    setPanning(false)
  }, [])

  // Dragging an artboard by its name (`drop-target.ts`): past a few px it follows the pointer, and
  // the drop sends the moves to the host.
  const [moving, setMoving] = useState<{
    id: string
    /** The ghost's top left corner, in world px. */
    at: { x: number; y: number }
    target?: DropTarget
  }>()
  const onArrangeRef = useRef(onArrange)
  onArrangeRef.current = onArrange
  const arrangeEnabled = Boolean(onArrange) && !pageArtboard && artboards.length > 1
  const dragsNames = arrangeEnabled && !panMode
  // "Drag to move" replaces the name's hint the first few times (`arrange-hint.ts`).
  const [hintCount, setHintCount] = useState(arrangeHintCount)
  const dragHint = dragsNames && hintCount < ARRANGE_HINT_LIMIT
  const countDragHint = useCallback(
    () => setHintCount(saveArrangeHintCount(arrangeHintCount() + 1)),
    [],
  )
  const startArrange = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, artboardId: string) => {
      if (event.button !== 0 || !onArrangeRef.current) return
      const handle = event.currentTarget
      const pointerId = event.pointerId
      const start = { x: event.clientX, y: event.clientY }
      let last = start
      let dragging = false
      let frame = 0
      let offset = { x: 0, y: 0 }
      let target: DropTarget | undefined
      const toWorld = (point: { x: number; y: number }) => {
        const rect = viewportBox.current?.getBoundingClientRect()
        const { x, y, zoom } = cameraRef.current
        return {
          x: (point.x - (rect?.left ?? 0) - x) / zoom,
          y: (point.y - (rect?.top ?? 0) - y) / zoom,
        }
      }
      const update = () => {
        const world = toWorld(last)
        const items = layoutRef.current
        target = dropTarget({
          items: items.map((item) => ({
            id: item.artboard.id,
            ...(item.artboard.row ? { row: item.artboard.row } : {}),
            ...(item.artboard.column ? { column: item.artboard.column } : {}),
            ...(item.artboard.platform ? { platform: item.artboard.platform } : {}),
            ...(item.artboard.screen ? { screen: item.artboard.screen } : {}),
            width: item.width,
            height: item.height,
          })),
          places: new Map(items.map((item) => [item.artboard.id, item])),
          dragged: artboardId,
          point: world,
          gap: GAP,
          rowGap: ROW_GAP,
          zoom: cameraRef.current.zoom,
        })
        setMoving({
          id: artboardId,
          at: { x: world.x - offset.x, y: world.y - offset.y },
          ...(target ? { target } : {}),
        })
      }
      // Near an edge of the canvas the camera moves under the pointer.
      const edgePan = () => {
        frame = 0
        const rect = viewportBox.current?.getBoundingClientRect()
        if (!dragging || !rect) return
        const speed = (inside: number) =>
          inside < EDGE_PAN
            ? Math.round(((EDGE_PAN - Math.max(0, inside)) / EDGE_PAN) * EDGE_PAN_SPEED)
            : 0
        const dx = speed(last.x - rect.left) - speed(rect.right - last.x)
        const dy = speed(last.y - rect.top) - speed(rect.bottom - last.y)
        if (!dx && !dy) return
        updateCamera((current) => ({ ...current, x: current.x + dx, y: current.y + dy }))
        update()
        frame = requestAnimationFrame(edgePan)
      }
      const move = (next: PointerEvent) => {
        if (next.pointerId !== pointerId) return
        last = { x: next.clientX, y: next.clientY }
        if (!dragging) {
          if (Math.hypot(last.x - start.x, last.y - start.y) < ARRANGE_THRESHOLD) return
          dragging = true
          const place = layoutRef.current.find((item) => item.artboard.id === artboardId)
          const from = toWorld(start)
          offset = { x: from.x - (place?.left ?? 0), y: from.y - (place?.top ?? 0) }
        }
        next.preventDefault()
        update()
        if (!frame) frame = requestAnimationFrame(edgePan)
      }
      const finish = (drop: boolean) => {
        handle.removeEventListener('pointermove', move)
        handle.removeEventListener('pointerup', up)
        handle.removeEventListener('pointercancel', cancel)
        handle.removeEventListener('lostpointercapture', cancel)
        window.removeEventListener('keydown', onEscape, true)
        cancelAnimationFrame(frame)
        if (!dragging) return
        setMoving(undefined)
        if (drop && target) {
          onArrangeRef.current?.(target.moves, artboardId)
          setHintCount(saveArrangeHintCount(ARRANGE_HINT_LIMIT))
        }
        // The click that follows the drag selects the artboard it moved, as a click would.
      }
      const up = (next: PointerEvent) => {
        if (next.pointerId === pointerId) finish(true)
      }
      const cancel = () => finish(false)
      const onEscape = (key: KeyboardEvent) => {
        if (key.key !== 'Escape' || !dragging) return
        key.preventDefault()
        key.stopPropagation()
        finish(false)
      }
      try {
        handle.setPointerCapture(pointerId)
      } catch {}
      handle.addEventListener('pointermove', move)
      handle.addEventListener('pointerup', up)
      handle.addEventListener('pointercancel', cancel)
      handle.addEventListener('lostpointercapture', cancel)
      window.addEventListener('keydown', onEscape, true)
    },
    [viewportBox, updateCamera],
  )

  const switchViewport = (next: CanvasViewport) => {
    editor.setViewport(next)
    setHold(FIT)
  }

  // Virtualization (`residency.ts`): the artboard in use and the ones on screen are live; the
  // others show their still. Zoomed out, every one is a still.
  const [zoomedOut, setZoomedOut] = useState(false)
  // A still that was clicked: wakes and stays live until the next zoom out (or another click).
  const [awake, setAwake] = useState<string>()
  // Live as the canvas zoomed out: they stay until their stills are as sharp as they show.
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(NO_ARTBOARDS)
  const previousLive = useRef<ReadonlySet<string>>(NO_ARTBOARDS)
  const [restCamera, setRestCamera] = useState(camera)
  const zoomedOutNow = nextZoomedOut(camera.zoom, zoomedOut)
  if (zoomedOutNow !== zoomedOut) {
    setZoomedOut(zoomedOutNow)
    if (zoomedOutNow) setAwake(undefined)
    setLeaving(zoomedOutNow ? previousLive.current : NO_ARTBOARDS)
  }
  const cameraMoving =
    restCamera.x !== camera.x || restCamera.y !== camera.y || restCamera.zoom !== camera.zoom
  useEffect(() => {
    if (!cameraMoving) return
    const timer = setTimeout(() => setRestCamera(camera), CAMERA_REST_MS)
    return () => clearTimeout(timer)
  }, [camera, cameraMoving])
  // The width in device px each still on screen shows at, once the camera stops: until then the
  // ones it has stretch.
  const wantedStills = useRef<Readonly<Record<string, number>>>({})
  if (!cameraMoving) {
    const next: Record<string, number> = {}
    for (const item of zoomedOutNow ? layout : []) {
      const place = { id: item.artboard.id, left: item.left, top: item.top }
      if (!onScreen({ ...place, width: item.width, height: item.height }, camera, box, 0)) continue
      next[item.artboard.id] = stillWidthFor(item.width, camera.zoom, window.devicePixelRatio || 1)
    }
    const before = wantedStills.current
    const ids = Object.keys(next)
    if (ids.length !== Object.keys(before).length || ids.some((id) => next[id] !== before[id])) {
      wantedStills.current = next
    }
  }
  const alwaysLiveKey = alwaysLive?.join('\n') ?? ''
  const pinnedArtboards = useMemo(
    () =>
      new Set(
        [
          ...(alwaysLiveKey ? alwaysLiveKey.split('\n') : []),
          selection?.artboardId,
          commentDraft?.artboardId,
          threadComment?.artboardId,
          settingsOpen ? editor.activeArtboardId : undefined,
          awake,
          editor.sketchArtboard,
          editor.seekingArtboardId,
        ].filter((id): id is string => Boolean(id)),
      ),
    [
      alwaysLiveKey,
      selection?.artboardId,
      commentDraft?.artboardId,
      threadComment?.artboardId,
      settingsOpen,
      editor.activeArtboardId,
      awake,
      editor.sketchArtboard,
      editor.seekingArtboardId,
    ],
  )
  /**
   * What the artboard's still would depict now. `measuredOnly` = only with this load's height (to
   * render one); otherwise the last known height counts (to check a cached one).
   */
  const contentOf = useCallback(
    (artboardId: string, measuredOnly: boolean): StillSource | undefined => {
      const item = layout.find((entry) => entry.artboard.id === artboardId)
      const height = measuredOnly ? item?.measured : item?.lastHeight
      if (!item || !height) return undefined
      return { html: editor.htmlOf(artboardId), viewport, height, width: item.width }
    },
    [layout, editor.htmlOf, viewport],
  )
  const pageOf = useCallback(
    (artboardId: string) => {
      const item = layout.find((entry) => entry.artboard.id === artboardId)
      return item && { html: editor.htmlOf(artboardId), viewport, width: item.width }
    },
    [layout, editor.htmlOf, viewport],
  )
  const onStoredHeight = useCallback(
    (artboardId: string, source: StillSource) => {
      const known = knownHeightKey(canvasId, artboardId, source.viewport)
      if (!known) return
      KNOWN_HEIGHTS.set(known, source.height)
      setStoredHeights((count) => count + 1)
    },
    [canvasId],
  )
  /**
   * How many times each sleeping artboard had loaded. One that wakes has the height of its last load
   * at once, but nothing answers for its page until it has loaded again.
   */
  const loadsAsleep = useRef(new Map<string, number>())
  const stillSource = useCallback(
    (artboardId: string) =>
      (loads[artboardId] ?? 0) > (loadsAsleep.current.get(artboardId) ?? 0)
        ? contentOf(artboardId, true)
        : undefined,
    [contentOf, loads],
  )
  const [liveKey, setLiveKey] = useState('')
  const gesture = Boolean(drop) || Boolean(editor.resizeCursorValue) || touch.touching
  const stillsTrigger = useMemo(
    () => ({ loads, revision: documents.revision, heights, viewport, liveKey, artboards }),
    [loads, documents.revision, heights, viewport, liveKey, artboards],
  )
  const artboardIds = useMemo(() => artboards.map((artboard) => artboard.id), [artboards])
  const urgentStill = useCallback(
    (artboardId: string) => zoomedOut && !pinnedArtboards.has(artboardId),
    [zoomedOut, pinnedArtboards],
  )
  const {
    stills,
    sharps,
    failed: failedStills,
    looking,
    improvable,
  } = useArtboardStills({
    canvasId,
    artboardIds,
    live: previousLive,
    sourceOf: stillSource,
    send: editor.send,
    trigger: stillsTrigger,
    paused: gesture || !stillsOn,
    urgent: urgentStill,
    wanted: wantedStills.current,
    pageOf,
    onStoredHeight,
    ...(stillsOn && canvasId && stillStore ? { store: stillStore } : {}),
  })
  const [freshStills, unavailableStills] = useMemo(() => {
    const ids = layout.map((item) => item.artboard.id)
    return [
      new Set(ids.filter((id) => sameStillSource(stills[id]?.source, contentOf(id, false)))),
      new Set(
        stillsOn
          ? ids.filter((id) => sameStillSource(failedStills[id], contentOf(id, false)))
          : ids,
      ),
    ]
  }, [layout, stills, failedStills, contentOf, stillsOn])
  const backdrops = useRef(new Map<string, { html: string; color: string }>())
  const backdropOf = useCallback(
    (artboardId: string) => {
      const html = editor.htmlOf(artboardId)
      const known = backdrops.current.get(artboardId)
      if (known?.html === html) return known.color
      const color = pageBackground(html)
      backdrops.current.set(artboardId, { html, color })
      return color
    },
    [editor.htmlOf],
  )
  const activeArtboardId = editor.activeArtboardId
  // Seeing a page needs no selection: without one, the first artboard opens.
  const playableId = activeArtboardId ?? shownArtboards[0]?.id
  const liveIds = useMemo(
    () =>
      liveArtboards({
        items: layout.map((item) => ({
          id: item.artboard.id,
          left: item.left,
          top: item.top,
          width: item.width,
          height: item.height,
        })),
        camera,
        box,
        pinned: pinnedArtboards,
        focused: new Set(activeArtboardId ? [activeArtboardId] : []),
        fresh: freshStills,
        failed: unavailableStills,
        looking,
        improvable,
        leaving,
        moving: cameraMoving,
        previous: previousLive.current,
        zoomedOut,
        hold: gesture,
      }),
    [
      layout,
      camera,
      box,
      pinnedArtboards,
      activeArtboardId,
      freshStills,
      unavailableStills,
      looking,
      improvable,
      leaving,
      cameraMoving,
      zoomedOut,
      gesture,
    ],
  )
  useEffect(() => {
    previousLive.current = liveIds
    for (const id of artboardIds) {
      if (!liveIds.has(id)) loadsAsleep.current.set(id, loads[id] ?? 0)
    }
    setLiveKey([...liveIds].sort().join('\n'))
  }, [liveIds, artboardIds, loads])
  const drawing = stillsOn && [...liveIds].some(urgentStill)
  useEffect(() => (drawing ? holdDrawer() : undefined), [drawing])
  const wakeArtboard = useCallback(
    (artboardId: string) => {
      setAwake(artboardId)
      editor.selectArtboard(artboardId)
      root.current?.focus()
    },
    [editor.selectArtboard, root],
  )

  /** Top right corner of a rectangle of an artboard in canvas px (where the comment box opens). */
  const canvasPointOf = useCallback(
    (artboardId: string, rect: ArtboardRect) => {
      const frame = layout.find((entry) => entry.artboard.id === artboardId)
      if (!frame) return { left: 0, top: 0 }
      return {
        left: camera.x + (frame.left + Math.min(rect.x + rect.width, frame.width)) * camera.zoom,
        top: camera.y + (frame.top + rect.y) * camera.zoom,
      }
    },
    [layout, camera],
  )

  const artboardName = useCallback(
    (artboardId: string) => artboards.find((artboard) => artboard.id === artboardId)?.name ?? '',
    [artboards],
  )

  // The host's prompt: Escape on the canvas (or in an artboard) closes it first, and a comment
  // being written or a thread opening closes it, so one field is open at a time.
  const promptRef = useRef(prompt)
  promptRef.current = prompt
  useEffect(() => {
    const extensions = editor.extensions.current
    extensions.onEscape = () => {
      const open = promptRef.current
      if (!open) return false
      open.onCancel()
      return true
    }
    return () => {
      extensions.onEscape = undefined
    }
  }, [editor.extensions])
  useEffect(() => {
    if (commentDraft || thread) promptRef.current?.onCancel()
  }, [commentDraft, thread])
  // A field that closes with the focus in it leaves it on `<body>`, where no key reaches the
  // canvas (Escape, Delete, ⌘Z): it goes back to the canvas.
  const fieldOpen = Boolean(prompt || commentDraft)
  const fieldWasOpen = useRef(fieldOpen)
  useEffect(() => {
    const closed = fieldWasOpen.current && !fieldOpen
    fieldWasOpen.current = fieldOpen
    const active = document.activeElement
    if (closed && (!active || active === document.body)) {
      root.current?.focus({ preventScroll: true })
    }
  }, [fieldOpen, root])
  /** Where the prompt goes and what it stays clear of, in canvas px. */
  const promptPlace = () => {
    if (!prompt) return undefined
    const frame = layout.find((entry) => entry.artboard.id === prompt.artboardId)
    const bounds = {
      left: 12,
      top: topInset,
      right: box.width - 12,
      bottom: box.height - REVEAL_BOTTOM,
    }
    if (!frame) return { target: { left: 12, top: topInset, right: 12, bottom: topInset }, bounds }
    const { x, y, zoom } = camera
    const left = x + frame.left * zoom
    const top = y + frame.top * zoom
    const rect = prompt.node?.rect
    const target = rect
      ? {
          left: left + rect.x * zoom,
          top: top + rect.y * zoom,
          right: left + Math.min(rect.x + rect.width, frame.width) * zoom,
          bottom: top + (rect.y + rect.height) * zoom,
        }
      : artboardPromptTarget(
          { left, top, right: left + frame.width * zoom, bottom: top + frame.height * zoom },
          bounds,
          headerSpace,
        )
    return { target, bounds }
  }
  const placedPrompt = promptPlace()
  /** The selection bubble, beside an element's prompt. */
  const promptAvoid = () => {
    const viewportElement = viewportBox.current
    const bar = viewportElement?.querySelector('.c4a-selection-bar')
    if (!viewportElement || !bar) return []
    const origin = viewportElement.getBoundingClientRect()
    const rect = bar.getBoundingClientRect()
    return [
      {
        left: rect.left - origin.left,
        top: rect.top - origin.top,
        right: rect.right - origin.left,
        bottom: rect.bottom - origin.top,
      },
    ]
  }

  // A thread opened from the comments panel: bring its element into view once it is located.
  const revealedThread = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!thread || !threadComment) {
      revealedThread.current = undefined
      return
    }
    if (revealedThread.current === thread.id) return
    const at = editor.located[threadComment.artboardId]?.[threadComment.path]
    if (!at) return
    revealedThread.current = thread.id
    reveal(threadComment.artboardId, at.rect)
  }, [thread, threadComment, editor.located, reveal])

  const activeEntry = activeArtboardId ? documents.read(activeArtboardId) : undefined
  const zoomMenu = usePopover()
  const editable = editor.editable
  const toolbarInsertables = editor.insertables.filter((insertable) => insertable.toolbar !== false)
  // A canvas narrower than the dock (a chat's side panel): the insert tools fold into one menu.
  const dock = useRef<HTMLDivElement>(null)
  const insertMenu = usePopover()
  const [dockWidths, setDockWidths] = useState<DockWidths>({})
  const level = dockLevel(box.width, dockWidths)
  const compactDock = level !== 'full'
  const tinyDock = level === 'tiny'
  // Its natural width at this level, from its items (the dock itself is capped at the canvas's
  // width), again whenever one of them changes size (the comment tool's menu button), comes or
  // goes. Not on every render: measuring makes the browser lay the canvas out, and a camera move
  // renders on every frame.
  useLayoutEffect(() => {
    const element = dock.current
    if (level === 'tiny' || !element) return
    const measure = () => {
      const width = naturalWidth(element)
      if (width) {
        setDockWidths((current) =>
          current[level] === width ? current : { ...current, [level]: width },
        )
      }
    }
    measure()
    if (typeof ResizeObserver !== 'function') return
    const sizes = new ResizeObserver(measure)
    const watch = () => {
      sizes.disconnect()
      for (const child of element.children) sizes.observe(child)
    }
    watch()
    const items = new MutationObserver(() => {
      measure()
      watch()
    })
    items.observe(element, { childList: true })
    return () => {
      sizes.disconnect()
      items.disconnect()
    }
  }, [level])
  const activeInsertable =
    insertMode && toolbarInsertables.find((insertable) => insertable.kind === editor.insertKind)
  // The tiny dock's menu also holds the hand and the pen.
  const menuInsertables = editable ? toolbarInsertables : []
  const toolMenu = tinyDock || (compactDock && menuInsertables.length > 0)
  const toolMenuIcon = activeInsertable ? (
    (activeInsertable.icon ?? <PlusIcon />)
  ) : tinyDock && panMode ? (
    <HandIcon />
  ) : tinyDock && drawMode ? (
    <PenIcon />
  ) : (
    <PlusIcon />
  )

  const dots = background === 'dots' ? dotTile(camera) : undefined
  const viewportStyle: CSSProperties = {
    // Not as CSS variables: everything in the canvas inherits them, and on every frame of a camera
    // move the browser would work out all of its styles again.
    ...(dots
      ? {
          backgroundSize: `${dots.size}px ${dots.size}px`,
          backgroundPosition: `${dots.x}px ${dots.y}px`,
        }
      : {}),
    ...(commentMode
      ? { cursor: COMMENT_CURSOR }
      : insertMode
        ? { cursor: 'crosshair' }
        : panMode
          ? { cursor: panning ? 'grabbing' : 'grab' }
          : {}),
  }

  // What the world draws, by functions that only change with what they draw: `WorldItem` then
  // leaves alone what a camera move does not change.
  const screenPlaces = useMemo(
    () =>
      screens.map((screen) => {
        const ids = new Set(screen.members.map((member) => member.id))
        const boxes = layout.flatMap((item) => {
          if (!ids.has(item.artboard.id)) return []
          const device = deviceOf(item.artboard)
          const side = device && isPhone(device) ? DEVICE_SIDE : 0
          return [
            {
              left: item.left - side,
              top: item.top - (device ? deviceTop(device) : 0),
              right: item.left + item.width + side,
              bottom: item.top + item.height + side,
            },
          ]
        })
        const left = Math.min(...boxes.map((box) => box.left))
        const top = Math.min(...boxes.map((box) => box.top))
        return {
          screen,
          left,
          top,
          width: Math.max(...boxes.map((box) => box.right)) - left,
          height: Math.max(...boxes.map((box) => box.bottom)) - top,
        }
      }),
    [screens, layout, deviceOf],
  )
  const renderScreen = useCallback(
    ({ screen, ...place }: (typeof screenPlaces)[number], zoom: number) => (
      <ScreenFrame
        box={place}
        copy={t.screens}
        headerSpace={
          SCREEN_HEADER + (screen.members.some((member) => member.caption) ? CAPTION_SPACE : 0)
        }
        members={screen.members.flatMap(({ id, platform }) => (platform ? [{ id, platform }] : []))}
        moving={moving !== undefined && screen.members.some((member) => member.id === moving.id)}
        name={screen.name}
        onNamePointerDown={dragsNames ? startArrange : undefined}
        onSelect={(artboardId) => {
          editor.selectArtboard(artboardId)
          root.current?.focus()
        }}
        onSynced={editable ? onScreenSynced : undefined}
        onUpdate={editable ? onScreenUpdate : undefined}
        status={screen.status}
        updating={screenUpdating}
        zoom={zoom}
      />
    ),
    [
      t.screens,
      moving,
      dragsNames,
      startArrange,
      editor.selectArtboard,
      root,
      editable,
      onScreenSynced,
      onScreenUpdate,
      screenUpdating,
    ],
  )
  // The selection's bubble and the pins stay inside the visible canvas: they follow the camera.
  const anchoring = useMemo(
    () =>
      new Set([
        selection?.artboardId,
        commentDraft?.artboardId,
        threadComment?.artboardId,
        ...(editor.showPins ? editor.openComments.map((comment) => comment.artboardId) : []),
      ]),
    [selection, commentDraft, threadComment, editor.showPins, editor.openComments],
  )
  const renderArtboard = useCallback(
    (item: (typeof layout)[number], zoom: number, live: boolean) => {
      const { artboard } = item
      const platform = artboard.platform && PLATFORM_NAMES[artboard.platform]
      const screen = screens.find(({ members }) => members.includes(artboard))
      const device = deviceOf(artboard)
      const ahead = screen?.status.behind.includes(artboard.id)
        ? screen.status.changed
            .filter((id) => id !== artboard.id)
            .map((id) => screen.members.find((member) => member.id === id)?.platform)
            .map((changed) => (changed ? PLATFORM_NAMES[changed] : ''))
            .join(', ')
        : ''
      // One of older content (being drawn again) still beats an empty page.
      const known = stills[artboard.id]
      const still = known?.source.viewport === viewport ? known : undefined
      const sharper = sharps[artboard.id]
      const sharp = sameStillSource(sharper?.source, still?.source) ? sharper : undefined
      const selectedHere = selection?.artboardId === artboard.id ? selection.node : undefined
      const hoverHere = live && hover?.artboardId === artboard.id ? hover.node : undefined
      const tools = !panMode && !commentMode && !insertMode && !drawMode
      return (
        <ArtboardFrame
          actions={
            <>
              {onOpenSettings ? (
                <button
                  aria-label={t.openSettings}
                  className="c4a-icon-button"
                  onClick={() => onOpenSettings(artboard.id)}
                  title={t.openSettings}
                  type="button"
                >
                  <SlidersIcon size={14} />
                </button>
              ) : null}
              {renderArtboardActions?.(artboard.id)}
            </>
          }
          bridge={editor.bridge}
          drop={
            drop?.artboardId === artboard.id
              ? { rect: drop.rect, kind: drop.kind, guides: drop.guides }
              : undefined
          }
          frameHtml={item.frameHtml}
          frameKey={item.frameKey}
          height={item.height}
          hover={
            hoverHere
              ? { ...editor.outline(hoverHere.rect, hoverHere), emphasis: commentMode }
              : undefined
          }
          id={artboard.id}
          left={item.left}
          top={item.top}
          live={live}
          name={screen && platform ? platform : artboard.name}
          {...(platform && !screen ? { platform } : {})}
          {...(device ? { device, deviceTitle: screen?.name ?? artboard.name } : {})}
          {...(ahead ? { behind: fillCopy(t.screens.behindHint, { base: ahead }) } : {})}
          {...(currentIds.has(artboard.id) ? { tag: t.currentArtboard } : {})}
          {...(artboard.caption ? { caption: artboard.caption } : {})}
          {...(onCaption && !panMode ? { onCaption } : {})}
          captionHint={t.captionHint}
          nameHint={dragHint ? t.artboardDragHint : t.artboardHint}
          onEvent={editor.onFrameEvent}
          onFocusArtboard={focusArtboard}
          onNamePointerDown={dragsNames ? startArrange : undefined}
          onNameRest={dragHint ? countDragHint : undefined}
          moving={
            moving !== undefined &&
            (moving.id === artboard.id ||
              screen?.members.some((member) => member.id === moving.id) === true)
          }
          onPin={(commentId) => {
            if (commentId !== 'draft') editor.openCommentThread(commentId)
          }}
          onHandleHover={onHandleHover}
          onResizeFit={
            selectedHere && editable && !selectedHere.locked
              ? (handle) => editor.fitToContent(artboard.id, selectedHere, handle)
              : undefined
          }
          onResizeStart={
            selectedHere && editable && !selectedHere.locked && selectedHere.tag !== 'body' && tools
              ? (event, handle) => editor.startResize(event, artboard.id, selectedHere, handle)
              : undefined
          }
          onSelectArtboard={(artboardId) => {
            editor.selectArtboard(artboardId)
            root.current?.focus()
          }}
          onWake={() => wakeArtboard(artboard.id)}
          pins={editor.pinsFor(artboard.id)}
          register={editor.register}
          selected={artboard.id === activeArtboardId}
          selection={selectedHere ? editor.outline(selectedHere.rect, selectedHere) : undefined}
          selectionBar={
            selectedHere && tools ? (
              <SelectionBubble
                commands={editor.commandsCache(artboard.id)}
                copy={t}
                editable={editable}
                node={selectedHere}
                onAskAssistant={
                  editor.commentsAvailable && editor.canSendToAssistant
                    ? () => editor.startComment(artboard.id, selectedHere, true)
                    : undefined
                }
                onComment={
                  editor.commentsAvailable
                    ? () => editor.startComment(artboard.id, selectedHere, false)
                    : undefined
                }
                onDragStart={
                  editable
                    ? (event) => editor.startElementDrag(event, artboard.id, selectedHere.nodeId)
                    : undefined
                }
                onOpenProperties={
                  onOpenProperties ? () => onOpenProperties(artboard.id) : undefined
                }
                actions={
                  renderBubbleActions && selection?.artboardId === artboard.id
                    ? renderBubbleActions(selection)
                    : undefined
                }
                menuItems={
                  renderBubbleMenuItems && selection?.artboardId === artboard.id
                    ? renderBubbleMenuItems(selection)
                    : undefined
                }
                openImage={editor.imageRequest === selectedHere.nodeId}
                revision={`${loads[artboard.id] ?? 0}:${documents.revision}`}
                scope={viewport === 'mobile' ? 'mobile' : 'base'}
              />
            ) : undefined
          }
          backdrop={backdropOf(artboard.id)}
          drawing={live && urgentStill(artboard.id) && !leaving.has(artboard.id)}
          sharp={sharp}
          still={still}
          title={t.frame.replace('{{artboard}}', artboard.name)}
          viewport={viewport}
          wakeLabel={t.wake.replace('{{artboard}}', artboard.name)}
          width={item.width}
          zoom={zoom}
        />
      )
    },
    [
      editor,
      t,
      root,
      documents,
      loads,
      viewport,
      screens,
      deviceOf,
      stills,
      sharps,
      selection,
      hover,
      drop,
      moving,
      panMode,
      commentMode,
      insertMode,
      drawMode,
      editable,
      activeArtboardId,
      currentIds,
      dragsNames,
      dragHint,
      countDragHint,
      startArrange,
      focusArtboard,
      wakeArtboard,
      backdropOf,
      urgentStill,
      leaving,
      onOpenSettings,
      onOpenProperties,
      onHandleHover,
      onCaption,
      renderArtboardActions,
      renderBubbleActions,
      renderBubbleMenuItems,
    ],
  )

  useCanvasTooltips()
  const colorArtboard = selection?.artboardId ?? activeArtboardId
  const { htmlOf } = editor
  const colorScope = useMemo(
    () => ({
      copy: t.colorPicker,
      pageHtml: () => (colorArtboard ? htmlOf(colorArtboard) : ''),
    }),
    [t.colorPicker, colorArtboard, htmlOf],
  )

  return (
    <ColorFieldContext.Provider value={colorScope}>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the canvas takes the shortcuts (⌘Z, Delete, Space) while focus is on it. */}
      <div
        className={['c4a-root c4a-canvas', className].filter(Boolean).join(' ')}
        data-arranging={moving ? '' : undefined}
        onKeyDown={editor.onRootKeyDown}
        onKeyUp={editor.onRootKeyUp}
        ref={root}
        tabIndex={-1}
      >
        {/* biome-ignore lint/a11y/useSemanticElements: the canvas is a div so the editor's ref type stays HTMLDivElement. */}
        <div
          aria-label={t.canvas}
          className="c4a-viewport"
          data-commenting={commentMode || undefined}
          data-panning={panMode || undefined}
          data-touch={touch.on || undefined}
          onPointerCancel={endPan}
          onPointerDown={(event) => {
            if (
              event.target !== event.currentTarget &&
              event.target !== event.currentTarget.firstChild
            )
              return
            root.current?.focus()
            editor.setSelection(undefined)
            startPan(event)
          }}
          onPointerMove={movePan}
          onPointerUp={endPan}
          ref={viewportBox}
          role="region"
          data-background={dots ? 'dots' : undefined}
          data-page={pageId ? '' : undefined}
          style={viewportStyle}
          {...{ [CANVAS_VIEWPORT_ATTRIBUTE]: '' }}
        >
          {artboards.length ? (
            <div
              className="c4a-world"
              style={{
                transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
                width: worldWidth,
              }}
            >
              {screenPlaces.map((place) => (
                <WorldItem
                  box={box}
                  camera={camera}
                  item={place}
                  key={`screen:${place.screen.name}`}
                  render={renderScreen}
                />
              ))}
              {layout.map((item) => (
                <WorldItem
                  box={box}
                  camera={camera}
                  follow={anchoring.has(item.artboard.id)}
                  item={item}
                  key={item.artboard.id}
                  live={liveIds.has(item.artboard.id)}
                  render={renderArtboard}
                />
              ))}
              {moving ? (
                <ArrangeOverlay layout={layout} moving={moving} zoom={camera.zoom} />
              ) : null}
            </div>
          ) : (
            <p className="c4a-empty">{t.empty}</p>
          )}
          {drawMode ? <DrawLayer editor={editor} /> : null}
          {moving ? (
            // Covers the artboards so the iframes do not take the drag's pointer.
            <div aria-hidden className="c4a-drag-layer" style={{ cursor: 'grabbing' }} />
          ) : null}
          {panMode || panning ? (
            // Drag layer: covers the artboards so the iframes do not swallow the gesture.
            <div
              aria-hidden
              className="c4a-drag-layer"
              onPointerCancel={endPan}
              onPointerDown={startPan}
              onPointerMove={movePan}
              onPointerUp={endPan}
              style={{ cursor: panning ? 'grabbing' : 'grab' }}
            />
          ) : null}

          <div
            className="c4a-toolbar c4a-view-bar"
            hidden={viewBar === 'none'}
            role="toolbar"
            aria-label={t.viewBar}
          >
            {onPlay ? (
              <button
                aria-label={t.play}
                className="c4a-tool"
                disabled={!playableId}
                onClick={() => playableId && onPlay(playableId)}
                title={t.play}
                type="button"
              >
                <PlayIcon />
              </button>
            ) : null}
            {onOpenSettings ? (
              <button
                aria-label={t.settings}
                aria-pressed={settingsOpen}
                className="c4a-tool"
                disabled={!activeArtboardId}
                onClick={() => activeArtboardId && onOpenSettings(activeArtboardId)}
                title={t.settings}
                type="button"
              >
                <SlidersIcon />
              </button>
            ) : null}
            <button
              aria-expanded={zoomMenu.open}
              aria-haspopup="menu"
              aria-label={t.zoomMenu}
              className="c4a-tool c4a-zoom"
              onClick={() => zoomMenu.setOpen(!zoomMenu.open)}
              ref={zoomMenu.anchor}
              title={t.zoomMenu}
              type="button"
            >
              {Math.round(camera.zoom * 100)}%
              <ChevronDownIcon size={12} />
            </button>
            <Popover
              align="end"
              anchor={zoomMenu.anchor}
              label={t.zoomMenu}
              onOpenChange={zoomMenu.setOpen}
              open={zoomMenu.open}
              role="menu"
            >
              <MenuItem icon={<PlusIcon />} onSelect={() => zoomAt(ZOOM_STEP)} shortcut="⌘+">
                {t.zoomIn}
              </MenuItem>
              <MenuItem icon={<MinusIcon />} onSelect={() => zoomAt(1 / ZOOM_STEP)} shortcut="⌘−">
                {t.zoomOut}
              </MenuItem>
              <MenuItem
                icon={<FitIcon />}
                onSelect={() => {
                  setHold(FIT)
                  zoomMenu.setOpen(false)
                }}
                shortcut="⇧1"
              >
                {t.zoomFit}
              </MenuItem>
              {artboards.some((artboard) => artboard.platform) ? (
                <MenuItem
                  checked={devicesOn}
                  onSelect={() => {
                    setDevicesOn(!devicesOn)
                    saveDevices(!devicesOn)
                  }}
                >
                  {t.showDevices}
                </MenuItem>
              ) : null}
              {ZOOM_PRESETS.map((preset) => (
                <MenuItem
                  key={preset}
                  onSelect={() => {
                    zoomAt(preset / cameraRef.current.zoom)
                    zoomMenu.setOpen(false)
                  }}
                  shortcut={preset === 1 ? '⇧0' : undefined}
                >
                  {`${Math.round(preset * 100)}%`}
                </MenuItem>
              ))}
              <MenuSeparator />
              <MenuLabel>{t.viewport}</MenuLabel>
              {(['desktop', 'mobile'] as const).map((option) => (
                <MenuItem
                  checked={viewport === option}
                  icon={option === 'mobile' ? <PhoneIcon /> : <MonitorIcon />}
                  key={option}
                  onSelect={() => {
                    switchViewport(option)
                    zoomMenu.setOpen(false)
                  }}
                  shortcut={viewport === option ? '✓' : undefined}
                >
                  {option === 'mobile' ? t.mobile : t.desktop}
                </MenuItem>
              ))}
            </Popover>
          </div>

          <div
            className="c4a-toolbar c4a-tool-bar"
            data-compact={compactDock ? '' : undefined}
            data-tiny={tinyDock ? '' : undefined}
            ref={dock}
            role="toolbar"
            aria-label={t.tools}
          >
            <button
              aria-label={t.selectTool}
              aria-pressed={editor.tool === 'select' && !editor.spaceHeld}
              className="c4a-tool"
              onClick={() => editor.setTool('select')}
              title={t.selectTool}
              type="button"
            >
              <PointerIcon />
            </button>
            {tinyDock ? null : (
              <button
                aria-label={t.handTool}
                aria-pressed={panMode}
                className="c4a-tool"
                onClick={() => editor.setTool('hand')}
                title={t.handTool}
                type="button"
              >
                <HandIcon />
              </button>
            )}
            {editor.drawAvailable && !tinyDock ? (
              <button
                aria-label={t.drawTool}
                aria-pressed={drawMode}
                className="c4a-tool"
                onClick={() => editor.setTool(editor.tool === 'draw' ? 'select' : 'draw')}
                title={t.drawTool}
                type="button"
              >
                <PenIcon />
              </button>
            ) : null}
            {drawMode ? (
              <PenOptions copy={t.draw} onChange={editor.setPen} pen={editor.pen} />
            ) : null}
            {onResponsive && !tinyDock ? (
              <button
                aria-label={t.responsive.open}
                className="c4a-tool"
                disabled={!playableId}
                onClick={() => playableId && onResponsive(playableId)}
                title={t.responsive.open}
                type="button"
              >
                <WidthIcon />
              </button>
            ) : null}
            {toolMenu ? (
              <>
                <span className="c4a-toolbar-separator" />
                <button
                  aria-expanded={insertMenu.open}
                  aria-haspopup="menu"
                  aria-label={t.insert}
                  aria-pressed={Boolean(activeInsertable) || (tinyDock && (panMode || drawMode))}
                  className="c4a-tool"
                  data-c4a-tools-more=""
                  disabled={!tinyDock && !activeArtboardId}
                  onClick={() => insertMenu.setOpen(!insertMenu.open)}
                  ref={insertMenu.anchor}
                  title={t.insert}
                  type="button"
                >
                  {toolMenuIcon}
                  <ChevronDownIcon size={12} />
                </button>
                <Popover
                  align="center"
                  anchor={insertMenu.anchor}
                  label={t.insert}
                  onOpenChange={insertMenu.setOpen}
                  open={insertMenu.open}
                  role="menu"
                  side="top"
                >
                  {tinyDock ? (
                    <>
                      <MenuItem
                        checked={panMode}
                        icon={<HandIcon />}
                        onSelect={() => {
                          editor.setTool('hand')
                          insertMenu.setOpen(false)
                        }}
                      >
                        {t.handTool}
                      </MenuItem>
                      {editor.drawAvailable ? (
                        <MenuItem
                          checked={drawMode}
                          icon={<PenIcon />}
                          onSelect={() => {
                            editor.setTool(editor.tool === 'draw' ? 'select' : 'draw')
                            insertMenu.setOpen(false)
                          }}
                        >
                          {t.drawTool}
                        </MenuItem>
                      ) : null}
                      {onResponsive ? (
                        <MenuItem
                          disabled={!playableId}
                          icon={<WidthIcon />}
                          onSelect={() => {
                            insertMenu.setOpen(false)
                            if (playableId) onResponsive(playableId)
                          }}
                        >
                          {t.responsive.open}
                        </MenuItem>
                      ) : null}
                      {menuInsertables.length ? <MenuSeparator /> : null}
                    </>
                  ) : null}
                  {menuInsertables.map((insertable) => (
                    <MenuItem
                      checked={insertMode && editor.insertKind === insertable.kind}
                      disabled={!activeArtboardId}
                      icon={insertable.icon}
                      key={insertable.kind}
                      onSelect={() => {
                        editor.toggleInsert(insertable.kind)
                        insertMenu.setOpen(false)
                      }}
                    >
                      {insertableLabel(insertable, t)}
                    </MenuItem>
                  ))}
                </Popover>
              </>
            ) : null}
            {editable && toolbarInsertables.length && !compactDock ? (
              <>
                <span className="c4a-toolbar-separator" />
                {toolbarInsertables.map((insertable) => {
                  const label = insertableLabel(insertable, t)
                  return (
                    <button
                      aria-label={label}
                      aria-pressed={insertMode && editor.insertKind === insertable.kind}
                      className="c4a-tool"
                      disabled={!activeArtboardId}
                      draggable
                      key={insertable.kind}
                      onClick={() => editor.toggleInsert(insertable.kind)}
                      // Dragging the icon onto an artboard: the mode turns on at the start and the
                      // bridge shows the spot and inserts on drop.
                      onDragEnd={(event) => {
                        if (event.dataTransfer.dropEffect === 'none') editor.setTool('select')
                      }}
                      onDragStart={(event) => {
                        event.dataTransfer.setData('text/plain', insertable.kind)
                        event.dataTransfer.effectAllowed = 'copy'
                        editor.toggleInsert(insertable.kind, true)
                      }}
                      title={label}
                      type="button"
                    >
                      {insertable.icon ?? label.slice(0, 1)}
                    </button>
                  )
                })}
              </>
            ) : null}
            {editable && toolbarHistory === 'toolbar' ? (
              <>
                <span className="c4a-toolbar-separator" />
                <button
                  aria-label={t.undo}
                  className="c4a-tool"
                  disabled={!activeEntry?.undo.length}
                  onClick={() => activeArtboardId && editor.stepFromBar(activeArtboardId, 'undo')}
                  title={t.undo}
                  type="button"
                >
                  <UndoIcon />
                </button>
                <button
                  aria-label={t.redo}
                  className="c4a-tool"
                  disabled={!activeEntry?.redo.length}
                  onClick={() => activeArtboardId && editor.stepFromBar(activeArtboardId, 'redo')}
                  title={t.redo}
                  type="button"
                >
                  <RedoIcon />
                </button>
              </>
            ) : null}
            {toolbarExtras}
            {editor.commentsAvailable ? (
              <>
                <span className="c4a-toolbar-separator" />
                <CommentToolSlot
                  commenting={editor.tool === 'comment'}
                  copy={t.comments}
                  onShowAll={() => onToggleCommentsPanel?.()}
                  onToggle={editor.toggleCommentMode}
                  onTogglePins={() => editor.setShowPins((current) => !current)}
                  openCount={editor.openComments.length}
                  panelOpen={commentsPanelOpen}
                  showPins={editor.showPins}
                />
              </>
            ) : null}
          </div>
          {editor.resizeCursorValue ? (
            <div
              aria-hidden
              className="c4a-drag-layer"
              style={{ cursor: editor.resizeCursorValue, zIndex: 20 }}
            />
          ) : null}
          {editor.resizeLabel ? (
            <span
              className="c4a-resize-label"
              style={{ left: editor.resizeLabel.x, top: editor.resizeLabel.y }}
            >
              {editor.resizeLabel.text}
            </span>
          ) : null}
          {commentDraft ? (
            <CommentComposer
              artboardName={artboardName(commentDraft.artboardId)}
              at={canvasPointOf(commentDraft.artboardId, commentDraft.node.rect)}
              busy={editor.commentBusy}
              canSendToAssistant={editor.canSendToAssistant}
              copy={t.comments}
              initialToAssistant={commentDraft.toAssistant}
              key={String(commentDraft.toAssistant)}
              label={commentDraft.label}
              onCancel={() => editor.setCommentDraft(undefined)}
              onSubmit={(input) => void editor.submitComment(input)}
              text={commentDraft.node.text}
              typed={editor.composerTyped}
            />
          ) : null}
          {prompt && placedPrompt ? (
            <PromptComposer
              artboardName={artboardName(prompt.artboardId)}
              {...(prompt.node ? { avoid: promptAvoid } : {})}
              bounds={placedPrompt.bounds}
              copy={t.comments}
              key={`${prompt.artboardId}\n${prompt.node?.path ?? ''}`}
              {...(prompt.node
                ? { label: layerName(prompt.node, t.layer), text: prompt.node.text }
                : {})}
              onCancel={prompt.onCancel}
              onSubmit={prompt.onSubmit}
              placeholder={prompt.placeholder}
              request={prompt.request}
              target={placedPrompt.target}
            />
          ) : null}
          {thread && threadComment ? (
            <CommentThread
              at={canvasPointOf(threadComment.artboardId, editor.commentRect(threadComment))}
              busy={editor.commentBusy}
              canSendToAssistant={editor.canSendToAssistant}
              canWrite
              comment={threadComment}
              copy={t.comments}
              onClose={() => editor.setThread(undefined)}
              onDelete={() => editor.removeComment(threadComment.id)}
              onEdit={(body) => editor.editComment(threadComment.id, body)}
              onReply={(input) => void editor.replyToThread(input)}
              onResolve={(resolved) => editor.resolveComment(threadComment.id, resolved)}
              openRequest={thread}
              settled={commentSettled?.(threadComment) ?? false}
            />
          ) : null}
        </div>
      </div>
    </ColorFieldContext.Provider>
  )
}

/**
 * What an artboard dragged by its name shows, in the world: a ghost of it under the pointer and
 * where it would land (a bar), their lines as thick on screen at any zoom.
 */
function ArrangeOverlay({
  layout,
  moving,
  zoom,
}: {
  layout: readonly { artboard: { id: string; name: string }; width: number; height: number }[]
  moving: { id: string; at: { x: number; y: number }; target?: DropTarget }
  zoom: number
}) {
  const item = layout.find((entry) => entry.artboard.id === moving.id)
  const indicator = moving.target?.indicator
  const line = 3 / zoom
  return (
    <>
      {item ? (
        <div
          aria-hidden
          className="c4a-arrange-ghost"
          style={{
            left: moving.at.x,
            top: moving.at.y,
            width: item.width,
            height: item.height,
            borderWidth: 2 / zoom,
          }}
        />
      ) : null}
      {indicator ? (
        <div
          aria-hidden
          className="c4a-arrange-drop"
          data-kind="line"
          style={
            indicator.axis === 'y'
              ? {
                  left: indicator.x - line / 2,
                  top: indicator.y,
                  width: line,
                  height: indicator.length,
                }
              : {
                  left: indicator.x,
                  top: indicator.y - line / 2,
                  width: indicator.length,
                  height: line,
                }
          }
        />
      ) : null}
    </>
  )
}
