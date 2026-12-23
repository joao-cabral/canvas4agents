import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { flushSync } from 'react-dom'
import type { ArtboardChannelEvent } from '../../channel.js'
import type { HistoryOptions } from '../../history.js'
import type {
  ArtboardCommand,
  ArtboardHover,
  ArtboardLocated,
  ArtboardMeasure,
  ArtboardNode,
  ArtboardRect,
  ArtboardResult,
  ArtboardTreeNode,
} from '../../protocol.js'
import {
  RESIZE_SNAP_SCREEN,
  type ResizeHandle,
  resizeCursor,
  resizeDeclarations,
  resizedSize,
  snapResize,
} from '../../resize.js'
import { artboardGuides } from '../../srcdoc.js'
import { type CanvasCameraControl, createCameraControl } from '../canvas/camera.js'
import { assistantReplied } from '../comments/comments.js'
import type { CanvasPen } from '../draw/ink.js'
import type {
  ArtboardCommentPin,
  ArtboardDrop,
  ArtboardFrameBridge,
  ArtboardHandle,
} from '../frame/artboard-frame.js'
import type { CanvasCopy } from '../i18n/index.js'
import { type CanvasInsertable, DEFAULT_INSERTABLES } from '../insert/insertables.js'
import { elementLabel, layerName } from '../layers/layer-names.js'
import { overlayHasFocus } from '../popover.js'
import type {
  ArtboardCommands,
  CanvasArtboard,
  CanvasComment,
  CanvasCommentsAdapter,
  CanvasViewport,
} from '../types.js'
import { useCanvasDocuments } from './documents.js'

/** Toolbar tool. */
export type CanvasTool = 'select' | 'hand' | 'comment' | 'insert' | 'draw'

/** What the bridge does with the pointer, from the tool (and the hand held with Space). */
export type CanvasBridgeTool = 'pan' | 'comment' | 'select' | 'insert-section' | 'insert-element'

/** A key that reached the canvas: from the app (focus on the canvas) or forwarded by a bridge. */
export type CanvasKeyInput = {
  key: string
  code: string
  meta: boolean
  ctrl: boolean
  shift: boolean
  alt: boolean
  phase: 'down' | 'up'
}

/** The canvas selection: the artboard and the element (bridge node). */
export type CanvasSelection = { artboardId: string; node: ArtboardNode }

/** A comment being written, tied to its element. */
export type CanvasCommentDraft = {
  artboardId: string
  node: Pick<ArtboardNode, 'path' | 'tag' | 'text' | 'rect'>
  label: string
  toAssistant: boolean
}

/** Hooks a canvas (camera) plugs into the editor. */
export type CanvasEditorExtensions = {
  /** Keys after undo and before the tools (zoom keys). `true` = handled. */
  onKey?: (input: CanvasKeyInput) => boolean
  /** Escape, before anything else it closes (a field the canvas shows for its host). `true` = handled. */
  onEscape?: () => boolean
  /** Escape with nothing open or selected. `true` = handled. */
  onEscapeIdle?: () => boolean
  /** Wheel/pinch forwarded by a bridge, in page px of that artboard. */
  onWheel?: (artboardId: string, event: Extract<ArtboardChannelEvent, { type: 'wheel' }>) => void
  /** An element chosen from outside the artboard (layers): bring it into view. */
  reveal?: (artboardId: string, rect: ArtboardRect) => void
}

export type CanvasEditorOptions = {
  artboards: readonly CanvasArtboard[]
  copy: CanvasCopy
  /** Every change (edit, undo, redo) with the artboard's clean HTML. */
  onChange?: (artboardId: string, html: string) => void
  /** No editing: selection, layers and comments (read) still work. */
  readOnly?: boolean
  /** Comments adapter; without it there is no comment tool. */
  comments?: CanvasCommentsAdapter
  /** Sends a comment (or a reply) to the assistant; without it there is no "Send to …". */
  onAskAssistant?: (comment: CanvasComment, message: string, reply: boolean) => void
  /** Elements in the insert toolbar. Default {@link DEFAULT_INSERTABLES}; `[]` hides them. */
  insertables?: readonly CanvasInsertable[]
  /** Labels of the component kinds of the page (bridge `kinds`), for outlines. */
  kindLabels?: Readonly<Record<string, string>>
  /** Extra bridge options for every artboard (kinds, CSP, base CSS…); keep it stable. */
  bridge?: ArtboardFrameBridge
  /** Refuses an edit whose HTML is over this many characters. Default 400 KB. */
  maxHtmlBytes?: number
  /** An edit was refused for size (show `copy.tooLarge`). */
  onTooLarge?: (artboardId: string) => void
  /** Undo steps and memory per artboard. */
  history?: HistoryOptions
  /** Name of who is commenting now (the draft pin). */
  currentUserName?: string
  /** Initial screen. Default desktop. */
  initialViewport?: CanvasViewport
  onSelectionChange?: (selection: CanvasSelection | undefined) => void
  /** Keys paused (a preview is open on top). */
  keysPaused?: boolean
  /**
   * Extra key handlers, for keys typed on the canvas or inside an artboard. They run in order
   * after undo/redo and before the canvas's own keys (V, H, C, zoom); return `true` to take the
   * key. Read on every key, so a new array each render is fine.
   */
  keyHandlers?: readonly ((input: CanvasKeyInput) => boolean)[]
  /**
   * Runs first on undo and redo (⌘Z, ⇧⌘Z, ⌘Y and `stepFromBar`): return `true` to take the step,
   * for a step of the host's own that came after the artboards' edits (a layout move).
   */
  onHistory?: (direction: 'undo' | 'redo') => boolean
  /**
   * The draw tool (P): free-hand strokes saved in the artboard's HTML as an
   * `<svg data-component="sketch">`, one undo step each. Default on when editable; `false` hides it.
   */
  drawing?: boolean
}

/** A stroke ready for the bridge (see `sketchStroke` in `draw/ink.ts`), in page px. */
export type CanvasSketchStroke = { path: string; box: ArtboardRect; color: string }

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  )
}

export function bridgeToolCommand(tool: CanvasBridgeTool): ArtboardCommand {
  if (tool === 'insert-section') return { type: 'setTool', tool: 'insert', insert: 'section' }
  if (tool === 'insert-element') return { type: 'setTool', tool: 'insert', insert: 'element' }
  return { type: 'setTool', tool }
}

export type CanvasEditor = ReturnType<typeof useCanvasEditor>

/**
 * Editing controller for a canvas of artboards: documents and undo per artboard, selection and
 * hover, bridge commands per artboard, tools (select, hand, comment, insert, draw), keyboard and
 * focus, dragging by the bubble's handle, resizing by the selection handles, comment drafts,
 * threads and pins. `<ArtboardCanvas editor={editor}>` draws it; panels (`Inspector`, `LayersPanel`) read it.
 *
 * ```tsx
 * const editor = useCanvasEditor({ artboards, copy, onChange: save })
 * <ArtboardCanvas editor={editor} />
 * ```
 */
export function useCanvasEditor(options: CanvasEditorOptions) {
  const {
    artboards,
    copy: t,
    readOnly = false,
    comments: commentsAdapter,
    insertables = DEFAULT_INSERTABLES,
    keysPaused = false,
  } = options
  const hostRef = useRef(options)
  hostRef.current = options
  const extensions = useRef<CanvasEditorExtensions>({})
  const [camera] = useState<CanvasCameraControl>(createCameraControl)
  const keyHandlersRef = useRef(options.keyHandlers)
  keyHandlersRef.current = options.keyHandlers
  const maxHtml = options.maxHtmlBytes ?? 400 * 1024
  const documents = useCanvasDocuments({
    sources: artboards,
    editable: !readOnly,
    onChange: (id, html) => hostRef.current.onChange?.(id, html),
    isTooLarge: (html) => html.length > maxHtml,
    onTooLarge: (id) => hostRef.current.onTooLarge?.(id),
    ...(options.history ? { history: options.history } : {}),
  })
  const {
    commit: commitDocument,
    step: stepDocument,
    read: readDocument,
    reload: reloadDocument,
    editable,
    revision,
  } = documents

  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLDivElement>(null)
  const [viewport, setViewportState] = useState<CanvasViewport>(
    options.initialViewport ?? 'desktop',
  )
  const [activeArtboardId, setActiveArtboardId] = useState<string | undefined>(artboards[0]?.id)
  const [tool, setTool] = useState<CanvasTool>('select')
  const [insertKind, setInsertKind] = useState<string>(insertables[0]?.kind ?? 'text')
  const insertKindRef = useRef(insertKind)
  insertKindRef.current = insertKind
  const [imageRequest, setImageRequest] = useState<string>()
  const [spaceHeld, setSpaceHeld] = useState(false)
  const [drop, setDrop] = useState<ArtboardDrop & { artboardId: string }>()
  // Height measured by the bridge, tied to the loaded HTML: a reload goes back to the screen
  // height until it measures again.
  const [heights, setHeights] = useState<Record<string, { key: number; height: number }>>({})
  const [selection, setSelection] = useState<CanvasSelection>()
  const [hover, setHover] = useState<{ artboardId: string; node: ArtboardHover }>()
  const [trees, setTrees] = useState<Record<string, ArtboardTreeNode | null>>({})
  // Bridge loads per artboard: the inspector reads `:root` and `<body>` again after a reload.
  const [loads, setLoads] = useState<Record<string, number>>({})
  const handles = useRef(new Map<string, ArtboardHandle>())
  const [commentDraft, setCommentDraft] = useState<CanvasCommentDraft>()
  const [thread, setThread] = useState<{ id: string }>()
  const [commentBusy, setCommentBusy] = useState(false)
  const [showPins, setShowPins] = useState(true)
  // Keys from the comment-mode click until the composer takes focus (`typed` from the bridge).
  const typedQueue = useRef('')
  const [typedTick, setTypedTick] = useState(0)
  const composerTyped = useMemo(
    () => ({
      tick: typedTick,
      take: () => {
        const text = typedQueue.current
        typedQueue.current = ''
        return text
      },
    }),
    [typedTick],
  )
  const [located, setLocated] = useState<Record<string, Record<string, ArtboardLocated>>>({})
  /** Comments an artboard has looked for, whether it still has their element or not. */
  const [sought, setSought] = useState<ReadonlySet<string>>(() => new Set())
  const [resizeLabel, setResizeLabel] = useState<{ x: number; y: number; text: string }>()
  const [resizeCursorValue, setResizeCursorValue] = useState<string>()

  const focusedArtboardId = selection?.artboardId ?? activeArtboardId
  const commentsAvailable = Boolean(commentsAdapter)

  const [pen, setPen] = useState<CanvasPen>({ color: 'red', size: 'thin' })
  const drawAvailable = editable && options.drawing !== false

  const panMode = tool === 'hand' || spaceHeld
  const commentMode = tool === 'comment' && !panMode
  const insertMode = tool === 'insert' && !panMode
  const drawMode = tool === 'draw' && !panMode && drawAvailable
  const insertable = insertables.find((entry) => entry.kind === insertKind)
  // Space turns the hand on at keydown and off at keyup, but the keyup can land where nobody
  // forwards it (a text field, `<body>` after the focused iframe reloaded, outside the window).
  useEffect(() => {
    if (!spaceHeld) return
    const releaseKey = (event: KeyboardEvent) => {
      if (event.key === ' ') setSpaceHeld(false)
    }
    const release = () => setSpaceHeld(false)
    window.addEventListener('keyup', releaseKey, true)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keyup', releaseKey, true)
      window.removeEventListener('blur', release)
    }
  }, [spaceHeld])
  // Drawing: the draw layer takes the pointer over the artboards, which only stop hovering.
  const bridgeTool: CanvasBridgeTool =
    panMode || drawMode
      ? 'pan'
      : commentMode
        ? 'comment'
        : insertMode
          ? insertable?.placement === 'section'
            ? 'insert-section'
            : 'insert-element'
          : 'select'
  const bridgeToolRef = useRef(bridgeTool)
  bridgeToolRef.current = bridgeTool
  useEffect(() => {
    for (const handle of handles.current.values()) {
      void handle.channel.send(bridgeToolCommand(bridgeTool))
    }
    if (bridgeTool === 'pan' || bridgeTool.startsWith('insert')) setHover(undefined)
    if (!bridgeTool.startsWith('insert')) setDrop(undefined)
  }, [bridgeTool])

  const register = useCallback((artboardId: string, handle: ArtboardHandle | undefined) => {
    if (handle) handles.current.set(artboardId, handle)
    else handles.current.delete(artboardId)
  }, [])

  const applyResult = useCallback(
    (artboardId: string, result: ArtboardResult) => {
      if (result.html !== undefined) commitDocument(artboardId, result.html)
      if (result.selection !== undefined) {
        setSelection(result.selection ? { artboardId, node: result.selection } : undefined)
      }
      if (result.tree !== undefined) {
        const tree = result.tree
        setTrees((current) => ({ ...current, [artboardId]: tree }))
      }
    },
    [commitDocument],
  )

  /** Sends a command and applies its answer (HTML → undo step, selection, tree). */
  const run = useCallback(
    async (artboardId: string, command: ArtboardCommand) => {
      const handle = handles.current.get(artboardId)
      if (!handle) return false
      const result = await handle.channel.send(command)
      if (!result.ok) return false
      applyResult(artboardId, result)
      return true
    },
    [applyResult],
  )

  /** Sends a command without applying its answer (reads: `inspect`, `locate`, `serialize`). */
  const send = useCallback(
    async (artboardId: string, command: ArtboardCommand): Promise<ArtboardResult | undefined> =>
      handles.current.get(artboardId)?.channel.send(command),
    [],
  )

  const edit = useCallback(
    (artboardId: string, command: ArtboardCommand) =>
      editable ? run(artboardId, command) : Promise.resolve(false),
    [editable, run],
  )

  // Text edits opening or open: keys reaching the app meanwhile are not one-letter shortcuts.
  const textEdits = useRef(0)
  /**
   * Opens the text editor. Focus goes into the iframe in the same tick: until `editText` reaches
   * the bridge, what the person types would go to the app ("h" turning on the hand).
   */
  const startTextEdit = useCallback(
    async (artboardId: string, nodeId: string) => {
      if (!editable) return false
      handles.current.get(artboardId)?.frame.current?.focus()
      textEdits.current++
      try {
        return await run(artboardId, { type: 'editText', nodeId })
      } finally {
        textEdits.current--
      }
    },
    [editable, run],
  )

  const commandsFor = useCallback(
    (artboardId: string): ArtboardCommands => ({
      applyStyle: (nodeId, declarations, styleOptions) => {
        const command: ArtboardCommand = { type: 'applyStyle', nodeId, declarations }
        if (styleOptions?.scope === 'mobile') command.scope = 'mobile'
        if (styleOptions?.preview) command.preview = true
        if (styleOptions?.fontHref) command.fontHref = styleOptions.fontHref
        return edit(artboardId, command)
      },
      setText: (nodeId, text) => edit(artboardId, { type: 'setText', nodeId, text }),
      setAttribute: (nodeId, name, value) =>
        edit(artboardId, { type: 'setAttribute', nodeId, name, value }),
      setAttributes: (nodeId, attributes) =>
        edit(artboardId, { type: 'setAttributes', nodeId, attributes }),
      getRootVariables: async () => {
        const result = await send(artboardId, { type: 'getRootVariables' })
        return result?.ok ? (result.variables ?? {}) : {}
      },
      setRootVariable: (name, value, variableOptions) =>
        edit(artboardId, {
          type: 'setRootVariable',
          name,
          value,
          ...(variableOptions?.preview ? { preview: true } : {}),
        }),
      snapshot: async (nodeId) => {
        const result = await send(artboardId, { type: 'snapshot', nodeId })
        return result?.ok ? (result.snapshot ?? null) : null
      },
      textStyles: async () => {
        const result = await send(artboardId, { type: 'textStyles' })
        return result?.ok ? (result.textStyles ?? []) : []
      },
      inspect: async (path) => {
        const result = await send(artboardId, { type: 'inspect', path })
        return result?.ok ? (result.node ?? null) : null
      },
      select: (nodeId) => run(artboardId, nodeId ? { type: 'select', nodeId } : { type: 'select' }),
      editText: (nodeId) => startTextEdit(artboardId, nodeId),
      setHidden: (nodeId, hidden) => edit(artboardId, { type: 'setHidden', nodeId, hidden }),
      remove: (nodeId) => edit(artboardId, { type: 'remove', nodeId }),
      duplicate: (nodeId) => edit(artboardId, { type: 'duplicate', nodeId }),
      move: (nodeId, to) => edit(artboardId, { type: 'move', nodeId, ...to }),
      replace: (nodeId, html) => edit(artboardId, { type: 'replace', nodeId, html }),
      undo: () => stepDocument(artboardId, 'undo'),
      redo: () => stepDocument(artboardId, 'redo'),
    }),
    [edit, run, send, stepDocument, startTextEdit],
  )
  // One commands object per artboard while `commandsFor` holds: the bubble reads variables and
  // text styles again when the commands change, not on every render.
  const commandsCache = useMemo(() => {
    const cache = new Map<string, ArtboardCommands>()
    return (artboardId: string) => {
      let commands = cache.get(artboardId)
      if (!commands) {
        commands = commandsFor(artboardId)
        cache.set(artboardId, commands)
      }
      return commands
    }
  }, [commandsFor])

  useEffect(() => {
    hostRef.current.onSelectionChange?.(selection)
  }, [selection])

  const selectionRef = useRef(selection)
  selectionRef.current = selection
  // Escape closes what is open first (insert or draw, composer, thread, comment mode), in this order.
  const layers = useRef({ draft: false, thread: false, mode: false, insert: false })
  layers.current = {
    insert: tool === 'insert' || tool === 'draw',
    draft: Boolean(commentDraft),
    thread: Boolean(thread),
    mode: tool === 'comment',
  }

  const focusRoot = useCallback(() => {
    if (!overlayHasFocus()) rootRef.current?.focus({ preventScroll: true })
  }, [])

  const handleKey = useCallback(
    (input: CanvasKeyInput) => {
      const bare = !input.meta && !input.ctrl && !input.alt
      const typed = input.key.length === 1 || /^(Delete|Backspace|Enter|Escape)$/.test(input.key)
      if (
        bare &&
        typed &&
        input.phase === 'down' &&
        (textEdits.current > 0 || (layers.current.draft && input.key !== 'Escape'))
      ) {
        return true
      }
      if (input.key === ' ') {
        setSpaceHeld(input.phase === 'down')
        return true
      }
      if (input.phase === 'up') return false
      const current = selectionRef.current
      const mod = input.meta || input.ctrl
      const key = input.key.toLowerCase()
      const artboardId = current?.artboardId ?? focusedArtboardId
      if (mod && (key === 'z' || key === 'y')) {
        const direction = key === 'y' || input.shift ? 'redo' : 'undo'
        if (hostRef.current.onHistory?.(direction)) return true
      }
      if (mod && (key === 'z' || key === 'y') && artboardId) {
        // Undo reloads the document: with the shortcut coming from inside it, focus would fall to
        // `<body>` with the old iframe and the next ⌘Z (or Escape, Delete) would reach nothing.
        focusRoot()
        stepDocument(artboardId, key === 'y' || input.shift ? 'redo' : 'undo')
        return true
      }
      for (const handler of keyHandlersRef.current ?? []) if (handler(input)) return true
      if (extensions.current.onKey?.(input)) return true
      if (!mod && !input.alt && key === 'h') {
        setTool('hand')
        return true
      }
      if (!mod && !input.alt && key === 'v') {
        setTool('select')
        return true
      }
      if (!mod && !input.alt && key === 'c' && commentsAvailable) {
        setTool((currentTool) => (currentTool === 'comment' ? 'select' : 'comment'))
        return true
      }
      if (!mod && !input.alt && key === 'p' && drawAvailable) {
        setCommentDraft(undefined)
        setTool((currentTool) => (currentTool === 'draw' ? 'select' : 'draw'))
        return true
      }
      if (key === 'escape') {
        if (extensions.current.onEscape?.()) return true
        const layer = layers.current
        if (layer.insert) {
          setTool('select')
          return true
        }
        if (layer.draft) {
          setCommentDraft(undefined)
          return true
        }
        if (layer.thread) {
          setThread(undefined)
          return true
        }
        if (layer.mode) {
          setTool('select')
          return true
        }
        if (!current && extensions.current.onEscapeIdle?.()) return true
      }
      if (!current) return false
      const { nodeId } = current.node
      const commands = commandsFor(current.artboardId)
      if (mod && key === 'd') {
        void commands.duplicate(nodeId)
        return true
      }
      if (key === 'delete' || key === 'backspace') {
        void commands.remove(nodeId)
        return true
      }
      // Shift+Enter goes up to the parent (the design tool shortcut), before Enter edits text.
      if (key === 'enter' && input.shift && !mod && !input.alt) {
        const parent = current.node.ancestors.at(-1)
        if (parent?.nodeId && current.node.tag !== 'body') void commands.select(parent.nodeId)
        return true
      }
      if (key === 'enter' && current.node.editableText) {
        void commands.editText(nodeId)
        return true
      }
      if (key === 'escape' && current.node.inOverlay) {
        void run(current.artboardId, { type: 'overlay', open: false })
        return true
      }
      if (key === 'escape') {
        setSelection(undefined)
        void commands.select(null)
        return true
      }
      return false
    },
    [
      focusedArtboardId,
      stepDocument,
      commandsFor,
      commentsAvailable,
      drawAvailable,
      focusRoot,
      run,
    ],
  )

  const onRootKey = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>, phase: 'down' | 'up') => {
      if (keysPaused || isTyping(event.target)) return
      // An event from a portal (popover, menu) bubbles through the React tree to the root
      // without being inside it in the DOM: a key typed in a menu is not a canvas shortcut.
      if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return
      if (phase === 'down' && event.key === ' ' && event.repeat) {
        event.preventDefault()
        return
      }
      const handled = handleKey({
        key: event.key,
        code: event.code,
        meta: event.metaKey,
        ctrl: event.ctrlKey,
        shift: event.shiftKey,
        alt: event.altKey,
        phase,
      })
      if (handled) event.preventDefault()
    },
    [handleKey, keysPaused],
  )
  const onRootKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => onRootKey(event, 'down'),
    [onRootKey],
  )
  const onRootKeyUp = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => onRootKey(event, 'up'),
    [onRootKey],
  )

  /**
   * Keyboard into the document: the bridge forwards shortcuts back, and what is typed right after
   * a click that opens text or the composer reaches it IN ORDER (it buffers them). With focus on
   * the app, the key raced ahead of the click message and was lost.
   */
  const keysToArtboard = useCallback((artboardId: string, keepTyping: boolean) => {
    const frame = handles.current.get(artboardId)?.frame.current
    if (!frame || document.activeElement === frame || overlayHasFocus()) return
    if (keepTyping && isTyping(document.activeElement)) return
    frame.focus({ preventScroll: true })
  }, [])

  const onFrameEvent = useCallback(
    (artboardId: string, event: ArtboardChannelEvent) => {
      switch (event.type) {
        case 'ready':
        case 'size': {
          const entry = readDocument(artboardId)
          if (!entry) return
          const key = entry.frameKey
          setHeights((current) =>
            current[artboardId]?.key === key && current[artboardId]?.height === event.height
              ? current
              : { ...current, [artboardId]: { key, height: event.height } },
          )
          if (event.type === 'ready') {
            if (bridgeToolRef.current !== 'select') {
              void send(artboardId, bridgeToolCommand(bridgeToolRef.current))
            }
            void send(artboardId, { type: 'guides', guides: artboardGuides(t.emptyGuides) })
            setLoads((current) => ({ ...current, [artboardId]: (current[artboardId] ?? 0) + 1 }))
            setHover((current) => (current?.artboardId === artboardId ? undefined : current))
            // The old iframe left the DOM: the Space keyup meant for it will not arrive.
            setSpaceHeld(false)
            void run(artboardId, { type: 'tree' })
            void flushSketchesRef.current(artboardId)
            // A reload of the same HTML (undo, screen switch): the selection comes back by path.
            const current = selectionRef.current
            if (current?.artboardId === artboardId) {
              void run(artboardId, { type: 'select', path: current.node.path })
            }
          }
          return
        }
        case 'hover':
          setHover(event.node ? { artboardId, node: event.node } : undefined)
          if (event.node && bridgeToolRef.current === 'comment') keysToArtboard(artboardId, true)
          return
        case 'select':
          setSelection(event.node ? { artboardId, node: event.node } : undefined)
          setActiveArtboardId(artboardId)
          // The bridge cancels mousedown (no text selection on the page), so the click leaves focus
          // nowhere: the document takes it (forwarded shortcuts, a double click next).
          keysToArtboard(artboardId, false)
          return
        case 'insertAt': {
          if (!editable) return
          const kind = insertKindRef.current
          const entry = hostRef.current.insertables ?? DEFAULT_INSERTABLES
          const chosen = entry.find((item) => item.kind === kind)
          const handle = handles.current.get(artboardId)
          if (!handle || !chosen) return
          const editsText = chosen.after === 'text'
          if (editsText) {
            handle.frame.current?.focus()
            textEdits.current++
          }
          void handle.channel
            .send({
              type: 'insert',
              html: chosen.html(t),
              placement: 'auto',
              targetId: event.targetId,
              position: event.position,
            })
            .then((result) => {
              if (!result.ok) return
              applyResult(artboardId, result)
              // Shift+click keeps the mode to place another of the same kind.
              if (event.keep) return
              setTool('select')
              const created = result.selection
              if (!created) return
              if (editsText) void startTextEdit(artboardId, created.nodeId)
              else if (chosen.after === 'image') setImageRequest(created.nodeId)
            })
            .finally(() => {
              if (editsText) textEdits.current--
            })
          return
        }
        case 'typed':
          typedQueue.current += event.text
          setTypedTick((tick) => tick + 1)
          return
        case 'comment':
          typedQueue.current = ''
          // Synchronous: the composer mounts and its `autoFocus` takes focus in this tick, before
          // the next key (which on the canvas would become a one-letter shortcut).
          flushSync(() => {
            setThread(undefined)
            setCommentDraft((current) => ({
              artboardId,
              node: {
                path: event.node.path,
                tag: event.node.tag,
                text: event.node.text,
                rect: event.node.rect,
              },
              label: layerName(event.node, t.layer),
              toAssistant: current?.toAssistant ?? false,
            }))
          })
          return
        case 'dblclick':
          void startTextEdit(artboardId, event.nodeId)
          return
        case 'key':
          if (!hostRef.current.keysPaused) handleKey(event)
          return
        case 'wheel':
          extensions.current.onWheel?.(artboardId, event)
          return
        case 'drag':
          if (event.indicator && bridgeToolRef.current.startsWith('insert')) {
            keysToArtboard(artboardId, true)
          }
          setDrop(
            event.indicator || event.guides.length
              ? { artboardId, rect: event.indicator, kind: event.kind, guides: event.guides }
              : undefined,
          )
          return
        case 'freeDrop':
          setDrop(undefined)
          if (editable) {
            void run(artboardId, {
              type: 'applyStyle',
              nodeId: event.nodeId,
              declarations: event.declarations,
              ...(viewport === 'mobile' ? { scope: 'mobile' as const } : {}),
            })
          }
          return
        case 'drop':
          setDrop(undefined)
          if (editable) {
            void run(artboardId, {
              type: 'move',
              nodeId: event.nodeId,
              targetId: event.targetId,
              position: event.position,
            })
          }
          return
        case 'rects':
          setSelection((current) =>
            current?.artboardId === artboardId && event.selected
              ? { ...current, node: { ...current.node, rect: event.selected } }
              : current,
          )
          setHover((current) =>
            current?.artboardId === artboardId && event.hovered
              ? { ...current, node: { ...current.node, rect: event.hovered } }
              : current,
          )
          return
        default:
          return
      }
    },
    [
      readDocument,
      editable,
      run,
      send,
      handleKey,
      viewport,
      t,
      applyResult,
      startTextEdit,
      keysToArtboard,
    ],
  )

  /** Cancels the drag or resize in progress (unmounting mid-gesture leaves nothing running). */
  const activeGesture = useRef<() => void>(undefined)
  useEffect(() => () => activeGesture.current?.(), [])

  /**
   * Drag by the bubble's handle: the pointer stays captured in the app (the iframe does not see
   * the gesture) and each move goes to the bridge in page px. Dropping commits through the same
   * `drop`/`freeDrop` as a drag inside the document. Alt at the start = free position.
   */
  const startElementDrag = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, artboardId: string, nodeId: string) => {
      const handle = handles.current.get(artboardId)
      const iframe = handle?.frame.current
      if (!handle || !iframe || event.button !== 0) return
      event.preventDefault()
      const button = event.currentTarget
      button.setPointerCapture(event.pointerId)
      const toPage = (input: { clientX: number; clientY: number }) => {
        const box = iframe.getBoundingClientRect()
        const scale = iframe.offsetWidth / (box.width || 1)
        return { x: (input.clientX - box.left) * scale, y: (input.clientY - box.top) * scale }
      }
      void handle.channel.send({ type: 'dragStart', nodeId, ...toPage(event), free: event.altKey })
      let frame = 0
      let last: { x: number; y: number } | undefined
      const move = (next: PointerEvent) => {
        last = toPage(next)
        if (frame) return
        frame = requestAnimationFrame(() => {
          frame = 0
          if (last) void handle.channel.send({ type: 'dragMove', ...last })
        })
      }
      let ended = false
      const end = (commit: boolean) => {
        if (ended) return
        ended = true
        activeGesture.current = undefined
        cancelAnimationFrame(frame)
        button.removeEventListener('pointermove', move)
        button.removeEventListener('pointerup', onUp)
        button.removeEventListener('pointercancel', onCancel)
        button.removeEventListener('lostpointercapture', onCancel)
        window.removeEventListener('keydown', onKey, true)
        if (commit && last) void handle.channel.send({ type: 'dragMove', ...last })
        void handle.channel.send({ type: 'dragEnd', commit: commit && Boolean(last) })
      }
      const onUp = () => end(true)
      const onCancel = () => end(false)
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== 'Escape') return
        key.preventDefault()
        key.stopPropagation()
        end(false)
      }
      button.addEventListener('pointermove', move)
      button.addEventListener('pointerup', onUp)
      button.addEventListener('pointercancel', onCancel)
      button.addEventListener('lostpointercapture', onCancel)
      window.addEventListener('keydown', onKey, true)
      activeGesture.current = () => end(false)
    },
    [],
  )

  /**
   * Resize by a selection handle. Each move becomes a size in page px (screen delta ÷ zoom), with
   * snapping to siblings and parent, and a preview (no undo step). Releasing commits the last size
   * in one `applyStyle` (one undo step, in the screen's scope). Escape gives up and reloads the
   * document with the saved HTML (dropping the preview).
   */
  const startResize = useCallback(
    (
      event: ReactPointerEvent<HTMLSpanElement>,
      artboardId: string,
      node: ArtboardNode,
      handle: ResizeHandle,
    ) => {
      const artboard = handles.current.get(artboardId)
      const iframe = artboard?.frame.current
      const boxElement = canvasRef.current
      if (!artboard || !iframe || !boxElement || event.button !== 0 || node.locked) return
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      // The layer covers the iframes in this tick: with the pointer over a document, the browser
      // hands moves to the iframe (another process) and the handle's capture would miss them.
      flushSync(() => setResizeCursorValue(resizeCursor(handle)))
      const scale = iframe.getBoundingClientRect().width / (iframe.offsetWidth || 1)
      const start = { width: node.rect.width, height: node.rect.height }
      const from = { x: event.clientX, y: event.clientY }
      const commands = commandsFor(artboardId)
      const scope = viewport === 'mobile' ? 'mobile' : 'base'
      let measure: ArtboardMeasure | undefined
      void artboard.channel.send({ type: 'measure', nodeId: node.nodeId }).then((result) => {
        if (result.ok) measure = result.measure
      })
      let last: Record<string, string> | undefined
      let frame = 0
      let pending: PointerEvent | undefined
      const update = (input: PointerEvent) => {
        // Images keep their ratio by default (Shift frees it); the rest only with Shift.
        const keepRatio = node.tag === 'img' ? !input.shiftKey : input.shiftKey
        const raw = resizedSize({
          start,
          handle,
          dx: input.clientX - from.x,
          dy: input.clientY - from.y,
          scale,
          keepRatio,
        })
        const snap = snapResize({
          size: raw,
          start,
          handle,
          keepRatio,
          measure,
          threshold: RESIZE_SNAP_SCREEN / scale,
        })
        last = resizeDeclarations({
          size: snap.size,
          handle,
          keepRatio,
          fillsParent: snap.fillsParent,
          styles: node.styles,
          parentDisplay: measure?.parent?.display ?? node.parent?.display,
        })
        void commands.applyStyle(node.nodeId, last, { scope, preview: true })
        setDrop({ artboardId, rect: null, kind: 'line', guides: snap.guides })
        const box = boxElement.getBoundingClientRect()
        setResizeLabel({
          x: input.clientX - box.left + 14,
          y: input.clientY - box.top + 14,
          text: `${snap.fillsParent ? '100%' : snap.size.width} × ${snap.size.height}`,
        })
      }
      const move = (next: PointerEvent) => {
        pending = next
        if (frame) return
        frame = requestAnimationFrame(() => {
          frame = 0
          if (pending) update(pending)
        })
      }
      let ended = false
      const end = (commit: boolean) => {
        if (ended) return
        ended = true
        activeGesture.current = undefined
        cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
        window.removeEventListener('keydown', onKey, true)
        setDrop(undefined)
        setResizeLabel(undefined)
        setResizeCursorValue(undefined)
        if (!last) return
        if (commit) void commands.applyStyle(node.nodeId, last, { scope })
        else reloadDocument(artboardId)
      }
      const onUp = (next: PointerEvent) => {
        if (frame) update(next)
        end(true)
      }
      const onCancel = () => end(false)
      const onKey = (key: KeyboardEvent) => {
        if (key.key !== 'Escape') return
        key.preventDefault()
        key.stopPropagation()
        end(false)
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('keydown', onKey, true)
      activeGesture.current = () => end(false)
    },
    [commandsFor, viewport, reloadDocument],
  )

  /** Double click on a handle: fit to content on its axis (`fit-content` width, `auto` height). */
  const fitToContent = useCallback(
    (artboardId: string, node: ArtboardNode, handle: ResizeHandle) => {
      if (node.locked) return
      const declarations: Record<string, string> = {}
      if (handle.x !== 0) declarations.width = 'fit-content'
      if (handle.y !== 0) declarations.height = 'auto'
      void commandsFor(artboardId).applyStyle(node.nodeId, declarations, {
        scope: viewport === 'mobile' ? 'mobile' : 'base',
      })
    },
    [commandsFor, viewport],
  )

  /** Turns insert mode on for `kind` (or off, pressing the same button again). */
  const toggleInsert = useCallback(
    (kind: string, force?: boolean) => {
      setCommentDraft(undefined)
      if (!force && tool === 'insert' && insertKind === kind) {
        setTool('select')
        return
      }
      setInsertKind(kind)
      setTool('insert')
    },
    [tool, insertKind],
  )

  // Each time the draw tool turns on, the first stroke on an artboard starts a new sketch; the
  // next ones of the same session grow it.
  const sketchSession = useRef(new Set<string>())
  // The artboard being drawn on stays live at any zoom (zoomed out, artboards are stills with no
  // bridge); strokes that reach it before its bridge is ready wait here, in order.
  const [sketchArtboard, setSketchArtboard] = useState<string>()
  const sketchQueue = useRef(
    new Map<string, { stroke: CanvasSketchStroke; done: (saved: boolean) => void }[]>(),
  )
  const drawModeRef = useRef(drawMode)
  drawModeRef.current = drawMode
  useEffect(() => {
    if (drawMode) sketchSession.current.clear()
    else if (![...sketchQueue.current.values()].some((queue) => queue.length)) {
      setSketchArtboard(undefined)
    }
  }, [drawMode])

  const flushing = useRef(new Set<string>())
  const flushSketches = useCallback(
    async (artboardId: string) => {
      const queue = sketchQueue.current.get(artboardId)
      if (!queue?.length || flushing.current.has(artboardId)) return
      flushing.current.add(artboardId)
      try {
        let reloads = 0
        while (queue.length) {
          const handle = handles.current.get(artboardId)
          const entry = queue[0]
          if (!handle || !entry) return
          const session = sketchSession.current
          const result = await handle.channel.send({
            type: 'appendSketchStroke',
            path: entry.stroke.path,
            box: entry.stroke.box,
            color: entry.stroke.color,
            ...(session.has(artboardId) ? {} : { newSketch: true }),
          })
          // Sent before the bridge ran: its `ready` answers `reloaded`, and the new one is ready.
          if (result.error === 'reloaded' && reloads++ < 3) continue
          // Not loaded (asleep, unmounted): the next `ready` tries again.
          if (!result.ok && /^(not_ready|reloaded|detached)$/.test(result.error ?? '')) return
          queue.shift()
          if (result.ok) {
            applyResult(artboardId, result)
            session.add(artboardId)
          }
          entry.done(result.ok)
        }
      } finally {
        flushing.current.delete(artboardId)
        if (!queue.length && !drawModeRef.current) setSketchArtboard(undefined)
      }
    },
    [applyResult],
  )
  const flushSketchesRef = useRef(flushSketches)
  flushSketchesRef.current = flushSketches

  /** The draw tool started a stroke on an artboard: it wakes (if asleep) and becomes the chosen one. */
  const startSketch = useCallback((artboardId: string) => {
    setSketchArtboard(artboardId)
    setActiveArtboardId(artboardId)
    setSelection((current) => (current && current.artboardId !== artboardId ? undefined : current))
  }, [])

  /**
   * Saves a stroke of the draw tool in the artboard's HTML: one bridge command, one undo step.
   * Resolves once it is saved (`true`) or refused; an artboard still waking gets it when ready.
   */
  const addSketchStroke = useCallback(
    (artboardId: string, stroke: CanvasSketchStroke) => {
      if (!drawAvailable || !stroke.path) return Promise.resolve(false)
      return new Promise<boolean>((resolve) => {
        const queue = sketchQueue.current.get(artboardId) ?? []
        sketchQueue.current.set(artboardId, queue)
        queue.push({ stroke, done: resolve })
        setSketchArtboard(artboardId)
        void flushSketches(artboardId)
      })
    },
    [drawAvailable, flushSketches],
  )

  /**
   * Undo/redo from a button. The button that empties its stack gets disabled and the browser moves
   * its focus to `<body>`: the canvas takes focus back for the next shortcut.
   */
  const stepFromBar = useCallback(
    (artboardId: string, direction: 'undo' | 'redo') => {
      if (hostRef.current.onHistory?.(direction)) return
      stepDocument(artboardId, direction)
      const entry = readDocument(artboardId)
      if (!(direction === 'undo' ? entry?.undo : entry?.redo)?.length) focusRoot()
    },
    [stepDocument, readDocument, focusRoot],
  )

  const startComment = useCallback(
    (artboardId: string, node: ArtboardNode, toAssistant: boolean) => {
      setThread(undefined)
      setCommentDraft({
        artboardId,
        node: { path: node.path, tag: node.tag, text: node.text, rect: node.rect },
        label: layerName(node, t.layer),
        toAssistant,
      })
    },
    [t.layer],
  )

  const openCommentThread = useCallback((commentId: string) => {
    setCommentDraft(undefined)
    setThread({ id: commentId })
  }, [])

  const toggleCommentMode = useCallback(() => {
    setCommentDraft(undefined)
    setTool((current) => (current === 'comment' ? 'select' : 'comment'))
  }, [])

  const comments = commentsAdapter?.comments
  const openComments = useMemo(
    () => (comments ?? []).filter((comment) => !comment.resolvedAt),
    [comments],
  )
  // Elements the canvas must find: open comments (with pins shown) and the thread's (it may be
  // resolved). Without pins or a thread, nothing to locate.
  const locatedComments = useMemo(
    () =>
      (comments ?? []).filter(
        (comment) => (showPins && !comment.resolvedAt) || comment.id === thread?.id,
      ),
    [comments, thread?.id, showPins],
  )
  // Where each comment's element is: read again on every load, edit and screen switch.
  useEffect(() => {
    void revision
    void loads
    void heights
    void viewport
    const byArtboard = new Map<string, { path: string; tag: string; text: string }[]>()
    const ids = locatedComments.map((comment) => [comment.id, comment.artboardId] as const)
    for (const comment of locatedComments) {
      byArtboard.set(comment.artboardId, [
        ...(byArtboard.get(comment.artboardId) ?? []),
        { path: comment.path, tag: comment.target.tag, text: comment.target.text },
      ])
    }
    let alive = true
    for (const [artboardId, anchors] of byArtboard) {
      void send(artboardId, { type: 'locate', anchors }).then((result) => {
        const found = result?.located
        if (alive && result?.ok && found) {
          setLocated((current) => ({ ...current, [artboardId]: found }))
          const here = ids.filter(([, at]) => at === artboardId).map(([id]) => id)
          setSought((current) =>
            here.every((id) => current.has(id)) ? current : new Set([...current, ...here]),
          )
        }
      })
    }
    return () => {
      alive = false
    }
  }, [locatedComments, revision, loads, heights, viewport, send])

  // An artboard shown as a still cannot look for a comment that comes from elsewhere (a review
  // link, another page): it wakes for it, one at a time.
  const seekingArtboardId = useMemo(
    () =>
      locatedComments.find(
        (comment) =>
          !sought.has(comment.id) &&
          artboards.some((artboard) => artboard.id === comment.artboardId),
      )?.artboardId,
    [locatedComments, sought, artboards],
  )

  /** Rectangle of a comment's element (page px); gone = the document's corner. */
  const commentRect = useCallback(
    (comment: CanvasComment): ArtboardRect => {
      const at = located[comment.artboardId]?.[comment.path]
      return at && at.tag === comment.target.tag ? at.rect : { x: 0, y: 0, width: 0, height: 0 }
    },
    [located],
  )

  const myName = options.currentUserName ?? ''
  const pc = t.comments
  const pinsFor = useCallback(
    (artboardId: string): ArtboardCommentPin[] => {
      if (!commentsAvailable) return []
      const pins: ArtboardCommentPin[] = (showPins ? openComments : [])
        .filter((comment) => comment.artboardId === artboardId)
        .map((comment) => ({
          id: comment.id,
          authorName: comment.authorName,
          authorAvatarUrl: comment.authorAvatarUrl,
          withAssistant: assistantReplied(comment),
          label: pc.pinLabel
            .replace('{{person}}', () => comment.authorName || pc.unknownAuthor)
            .replace('{{target}}', () => comment.target.label),
          rect: commentRect(comment),
          active: thread?.id === comment.id,
        }))
      // The open thread shows its pin even with pins hidden (or the comment resolved).
      const threadComment = thread
        ? comments?.find((comment) => comment.id === thread.id)
        : undefined
      if (
        threadComment?.artboardId === artboardId &&
        !pins.some((pin) => pin.id === threadComment.id)
      ) {
        pins.push({
          id: threadComment.id,
          authorName: threadComment.authorName,
          authorAvatarUrl: threadComment.authorAvatarUrl,
          withAssistant: assistantReplied(threadComment),
          label: threadComment.target.label,
          rect: commentRect(threadComment),
          active: true,
        })
      }
      if (commentDraft?.artboardId === artboardId) {
        pins.push({
          id: 'draft',
          authorName: myName || null,
          withAssistant: false,
          label: commentDraft.label,
          rect: commentDraft.node.rect,
          active: true,
          pending: true,
        })
      }
      return pins
    },
    [
      commentsAvailable,
      showPins,
      openComments,
      comments,
      commentRect,
      thread,
      commentDraft,
      myName,
      pc.pinLabel,
      pc.unknownAuthor,
    ],
  )
  const threadComment = thread ? comments?.find((comment) => comment.id === thread.id) : undefined

  /** Runs an adapter call with the busy flag; a rejection keeps the UI as it was. */
  const commentCall = useCallback(async <T>(call: () => Promise<T> | T) => {
    setCommentBusy(true)
    try {
      return { ok: true as const, value: await call() }
    } catch (error) {
      console.error('[canvas4agents] comment adapter failed', error)
      return { ok: false as const }
    } finally {
      setCommentBusy(false)
    }
  }, [])

  const submitComment = useCallback(
    async ({ body, sendToAssistant }: { body: string; sendToAssistant: boolean }) => {
      const draft = commentDraft
      const adapter = hostRef.current.comments
      if (!draft || !adapter || commentBusy) return
      const result = await commentCall(() =>
        adapter.add({
          artboardId: draft.artboardId,
          path: draft.node.path,
          target: { tag: draft.node.tag, label: draft.label, text: draft.node.text },
          body,
          ...(sendToAssistant ? { sentToAssistant: true } : {}),
        }),
      )
      if (!result.ok) return
      setCommentDraft((current) => (current === draft ? undefined : current))
      const created = result.value
      if (sendToAssistant && created) {
        hostRef.current.onAskAssistant?.(created, body, false)
        setThread({ id: created.id })
      }
    },
    [commentDraft, commentBusy, commentCall],
  )

  const replyToThread = useCallback(
    async ({ body, sendToAssistant }: { body: string; sendToAssistant: boolean }) => {
      const comment = threadComment
      const adapter = hostRef.current.comments
      if (!comment || !adapter) return
      const result = await commentCall(() =>
        adapter.reply(comment.id, { body, ...(sendToAssistant ? { sentToAssistant: true } : {}) }),
      )
      if (result.ok && sendToAssistant) hostRef.current.onAskAssistant?.(comment, body, true)
    },
    [threadComment, commentCall],
  )

  const resolveComment = useCallback(
    (commentId: string, resolved: boolean) => {
      const adapter = hostRef.current.comments
      if (!adapter) return
      void commentCall(() => adapter.resolve(commentId, resolved))
      if (resolved && thread?.id === commentId) setThread(undefined)
    },
    [commentCall, thread?.id],
  )

  const editComment = useCallback(
    (commentId: string, body: string) => {
      const adapter = hostRef.current.comments
      if (adapter) void commentCall(() => adapter.edit(commentId, body))
    },
    [commentCall],
  )

  const removeComment = useCallback(
    (commentId: string) => {
      const adapter = hostRef.current.comments
      if (!adapter) return
      void commentCall(() => adapter.remove(commentId))
      if (thread?.id === commentId) setThread(undefined)
    },
    [commentCall, thread?.id],
  )

  /** Outline of an element (selection or hover) with its layer name. */
  const outline = useCallback(
    (rect: ArtboardRect, node: Pick<ArtboardNode, 'tag' | 'id' | 'marker' | 'kind'>) => ({
      rect,
      label: elementLabel(node, t.layer, hostRef.current.kindLabels),
    }),
    [t.layer],
  )

  /** Switches every artboard between desktop and mobile (each reloads with its newest HTML). */
  const setViewport = useCallback(
    (next: CanvasViewport) => {
      if (next === viewport) return
      for (const artboard of hostRef.current.artboards) reloadDocument(artboard.id)
      setViewportState(next)
    },
    [viewport, reloadDocument],
  )

  /** Chooses an artboard (panels and shortcuts act on it when nothing is selected). */
  const selectArtboard = useCallback((artboardId: string) => {
    setActiveArtboardId(artboardId)
    setSelection((current) => (current && current.artboardId !== artboardId ? undefined : current))
  }, [])

  /**
   * Selects an element from outside the artboard (layers) and brings it into view. `by: 'path'`
   * takes the agent's element id (a path such as `1.0.2`, as canvas_describe gives it).
   */
  const selectNode = useCallback(
    async (artboardId: string, nodeId: string, by: 'nodeId' | 'path' = 'nodeId') => {
      const result = await send(
        artboardId,
        by === 'path' ? { type: 'select', path: nodeId } : { type: 'select', nodeId },
      )
      if (!result?.ok) return
      applyResult(artboardId, result)
      setActiveArtboardId(artboardId)
      if (result.selection) extensions.current.reveal?.(artboardId, result.selection.rect)
    },
    [send, applyResult],
  )

  /** Newest HTML of an artboard (what export and save read). */
  const htmlOf = useCallback(
    (artboardId: string) =>
      readDocument(artboardId)?.current ??
      hostRef.current.artboards.find((artboard) => artboard.id === artboardId)?.html ??
      '',
    [readDocument],
  )

  /**
   * HTML of an artboard after closing an open text edit (its answer only arrives when it ends):
   * read this before saving or exporting.
   */
  const settle = useCallback(
    async (artboardId: string) => {
      if (editable) await run(artboardId, { type: 'finishEdit' })
      return htmlOf(artboardId)
    },
    [editable, run, htmlOf],
  )

  return {
    artboards,
    copy: t,
    insertables,
    editable,
    revision,
    documents,
    rootRef,
    canvasRef,
    handles,
    extensions,
    /** The camera of the canvas showing these artboards (see {@link CanvasCameraControl}). */
    camera,
    bridge: options.bridge,
    // Screen
    viewport,
    setViewport,
    // Tools
    tool,
    setTool,
    insertKind,
    toggleInsert,
    spaceHeld,
    panMode,
    commentMode,
    insertMode,
    bridgeTool,
    // Drawing
    drawAvailable,
    drawMode,
    pen,
    setPen,
    sketchArtboard,
    startSketch,
    addSketchStroke,
    // Bridge state
    activeArtboardId: focusedArtboardId,
    selectArtboard,
    selection,
    setSelection,
    selectNode,
    hover,
    drop,
    trees,
    loads,
    heights,
    imageRequest,
    resizeLabel,
    resizeCursorValue,
    // Bridge
    register,
    onFrameEvent,
    run,
    send,
    edit,
    applyResult,
    commandsFor,
    commandsCache,
    startTextEdit,
    stepFromBar,
    htmlOf,
    settle,
    replace: documents.replace,
    // Gestures
    startElementDrag,
    startResize,
    fitToContent,
    // Keyboard
    handleKey,
    onRootKeyDown,
    onRootKeyUp,
    // Comments
    commentsAvailable,
    canSendToAssistant: Boolean(options.onAskAssistant),
    comments: comments ?? [],
    commentBusy,
    showPins,
    setShowPins,
    commentDraft,
    setCommentDraft,
    thread,
    setThread,
    threadComment,
    openComments,
    composerTyped,
    startComment,
    openCommentThread,
    toggleCommentMode,
    submitComment,
    replyToThread,
    resolveComment,
    editComment,
    removeComment,
    located,
    commentRect,
    pinsFor,
    /** An artboard that must be live to find the element of a comment. */
    seekingArtboardId,
    outline,
  }
}
