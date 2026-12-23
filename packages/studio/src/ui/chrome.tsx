// The Studio's controls float on the canvas as pills in the style of its toolbars, with no header
// bar. Top left: the switchers (projects, files, artboards) and the view toggle, or on an empty file
// a way to make the first artboard. Top right, left of the zoom pill: undo and redo, the agent's
// status and export. Bottom left: a short-lived status line. Page mode adds a bar above the page.
import {
  ArrowLeftIcon,
  type CanvasViewport,
  LinkIcon,
  MenuItem,
  MenuSeparator,
  MonitorIcon,
  MoreIcon,
  PhoneIcon,
  PlusIcon,
  Popover,
  RedoIcon,
  SlidersIcon,
  UndoIcon,
  UploadIcon,
  type usePopover,
} from 'canvas4agents/react'
import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  Switcher,
  type SwitcherProps,
  type ViewMode,
  ViewToggle,
} from './switcher.js'

export type AgentBadgeStatus = 'off' | 'connecting' | 'connected' | 'closed'

const AGENT_LABELS: Record<AgentBadgeStatus, string> = {
  off: 'Agent: offline',
  connecting: 'Agent: connecting',
  connected: 'Agent: live',
  closed: 'Agent: offline',
}
const AGENT_TITLE = 'The agent sees and edits this canvas live while it is connected'

export function AgentBadge({
  status,
  compact,
  folder,
}: {
  status: AgentBadgeStatus
  compact?: boolean
  folder?: string
}) {
  const label = AGENT_LABELS[status]
  return (
    <span
      className="c4a-studio-agent"
      data-status={status}
      data-tooltip={`${label}. ${AGENT_TITLE}${folder ? ` (${folder})` : ''}`}
    >
      {compact ? label.replace('Agent: ', '') : label}
    </span>
  )
}

/** The switchers the pills and the page bar share. */
export type Switchers = {
  /** Only with more than one project. */
  projects?: SwitcherProps
  files: SwitcherProps
  artboards: SwitcherProps
}

function ProjectAndFile({
  switchers,
  triggerClassName,
  divider,
}: {
  switchers: Switchers
  triggerClassName?: string
  divider: ReactNode
}) {
  const trigger = triggerClassName ? { triggerClassName } : {}
  return (
    <>
      {switchers.projects ? (
        <>
          <Switcher {...switchers.projects} {...trigger} noun="project" />
          {divider}
        </>
      ) : null}
      <Switcher {...switchers.files} {...trigger} noun="file" />
    </>
  )
}

const SEPARATOR = <span className="c4a-toolbar-separator" />

const pillWidth = (maxWidth: number | undefined): CSSProperties | undefined =>
  maxWidth === undefined ? undefined : { maxWidth }

/** Top left on an empty file: the switchers, the agent's status and a way to make an artboard. */
export function EmptyPill({
  status,
  folder,
  switchers,
  maxWidth,
}: {
  status: AgentBadgeStatus
  folder: string
  switchers: Switchers
  /** The room it has (a narrow Studio): the names shorten to fit. */
  maxWidth?: number
}) {
  return (
    <div
      aria-label="Canvas"
      className="c4a-root c4a-toolbar c4a-studio-pill c4a-studio-pill-left"
      role="toolbar"
      style={pillWidth(maxWidth)}
    >
      <ProjectAndFile divider={SEPARATOR} switchers={switchers} />
      {status === 'off' ? null : (
        <>
          {SEPARATOR}
          <span className="c4a-studio-pill-text">
            <AgentBadge folder={folder} status={status} />
          </span>
        </>
      )}
      {switchers.artboards.onCreate ? (
        <>
          {SEPARATOR}
          <button
            className="c4a-tool c4a-studio-pill-button"
            data-tooltip="Make a blank artboard"
            onClick={switchers.artboards.onCreate}
            type="button"
          >
            <PlusIcon size={14} />
            New artboard
          </button>
        </>
      ) : null}
    </div>
  )
}

/** Top left: the switchers and the view toggle. */
export function CanvasPill({
  switchers,
  mode,
  onModeChange,
  maxWidth,
  viewToggle = true,
  more,
}: {
  switchers: Switchers
  mode: ViewMode
  onModeChange: (mode: ViewMode) => void
  /** The room it has (a narrow Studio): the names shorten to fit. */
  maxWidth?: number
  /** False in a narrow Studio: the toggle is in the "⋯" menu. */
  viewToggle?: boolean
  /** A narrow Studio's "⋯" (`MoreMenu`), at the end: the pill is then the only one on top. */
  more?: ReactNode
}) {
  return (
    <div
      aria-label="Artboards and view"
      className="c4a-root c4a-toolbar c4a-studio-pill c4a-studio-pill-left"
      role="toolbar"
      style={pillWidth(maxWidth)}
    >
      <ProjectAndFile divider={SEPARATOR} switchers={switchers} />
      {SEPARATOR}
      <Switcher {...switchers.artboards} />
      {viewToggle ? (
        <>
          {SEPARATOR}
          <ViewToggle mode={mode} onChange={onModeChange} />
        </>
      ) : null}
      {more ? (
        <>
          {SEPARATOR}
          {more}
        </>
      ) : null}
    </div>
  )
}

/** Undo and redo of the active artboard (the editor keeps one history per artboard). */
export type HistoryControls = {
  canUndo: boolean
  canRedo: boolean
  onStep: (direction: 'undo' | 'redo') => void
}

/**
 * The "⋯" button and its menu (a narrow Studio): `items`, an **Export…** row that opens
 * `exportItems` in place (with a way back), then the agent's status. `menu` is the Export menu's
 * popover, so ⇧⌘E opens it.
 */
export function MoreMenu({
  menu,
  items,
  exportItems,
  shareItems,
  status,
  folder,
}: {
  menu: ReturnType<typeof usePopover>
  items: ReactNode
  /** The Export menu's items, shown in place of `items` from the Export… row. */
  exportItems?: ReactNode
  /** The Share panel, shown in place of `items` from the Share… row. */
  shareItems?: ReactNode
  status: AgentBadgeStatus
  folder: string
}) {
  const [inside, setInside] = useState<'Export' | 'Share'>()
  const shown = inside === 'Export' ? exportItems : inside === 'Share' ? shareItems : undefined
  const setMenuOpen = menu.setOpen
  const setOpen = (open: boolean) => {
    setMenuOpen(open)
    if (!open) setInside(undefined)
  }
  return (
    <>
      <button
        aria-expanded={menu.open}
        aria-haspopup="menu"
        aria-label="More"
        className="c4a-tool"
        data-c4a-more=""
        data-tooltip="More"
        onClick={() => setOpen(!menu.open)}
        ref={menu.anchor as RefObject<HTMLButtonElement | null>}
        type="button"
      >
        <MoreIcon size={15} />
      </button>
      <Popover
        align="end"
        anchor={menu.anchor}
        className="c4a-studio-more-menu"
        label="More"
        onOpenChange={setOpen}
        open={menu.open}
        role="menu"
      >
        {shown ? (
          <>
            <MenuItem icon={<ChevronLeftIcon />} onSelect={() => setInside(undefined)}>
              {inside}
            </MenuItem>
            <MenuSeparator />
            {shown}
          </>
        ) : (
          <>
            {items}
            {shareItems ? (
              <MenuItem icon={<LinkIcon />} onSelect={() => setInside('Share')} shortcut="›">
                Share…
              </MenuItem>
            ) : null}
            {exportItems ? (
              <MenuItem icon={<UploadIcon />} onSelect={() => setInside('Export')} shortcut="›">
                Export…
              </MenuItem>
            ) : null}
            {status === 'off' ? null : (
              <p className="c4a-studio-more-agent">
                <AgentBadge folder={folder} status={status} />
              </p>
            )}
          </>
        )}
      </Popover>
    </>
  )
}

/** A row of small buttons in a menu (zoom, view, history): one line instead of a row each. */
export function MenuRow({
  label,
  title = label,
  shortcut,
  children,
}: {
  label: string
  /** What the row shows on its left (default `label`), such as the zoom's %. */
  title?: ReactNode
  shortcut?: string
  children: ReactNode
}) {
  return (
    <fieldset aria-label={label} className="c4a-studio-menu-row">
      <span className="c4a-studio-menu-row-label">{title}</span>
      <span className="c4a-studio-menu-row-buttons">{children}</span>
      {shortcut ? <span className="c4a-menu-shortcut">{shortcut}</span> : null}
    </fieldset>
  )
}

/** A button of a {@link MenuRow}: a menu item to the keyboard (arrows reach it). */
export function MenuChip({
  label,
  onSelect,
  pressed,
  disabled,
  children,
}: {
  label: string
  onSelect: () => void
  pressed?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  return (
    <button
      aria-label={label}
      className="c4a-studio-menu-chip"
      data-tooltip={label}
      disabled={disabled}
      onClick={onSelect}
      tabIndex={-1}
      type="button"
      {...(pressed === undefined
        ? { role: 'menuitem' }
        : { role: 'menuitemradio', 'aria-checked': pressed })}
    >
      {children}
    </button>
  )
}

/** Top right, left of the canvas's zoom pill: undo and redo, the agent's status and export. */
export function ActionsPill({
  main,
  status,
  folder,
  exportMenu,
  shareMenu,
  sidePanel,
  history,
  more,
  onLeftChange,
}: {
  main: RefObject<HTMLElement | null>
  /** The side panel on screen, if any: opening one moves the zoom pill. */
  sidePanel: string | null
  status: AgentBadgeStatus
  folder: string
  /** The Export menu's trigger (`ExportMenu`); not shown with `more`. */
  exportMenu: ReactNode
  /** The Share menu's trigger (`ShareMenu`), when the server shares; not shown with `more`. */
  shareMenu?: ReactNode
  /** Null when the canvas is read-only. */
  history: HistoryControls | null
  /**
   * A narrow Studio: a "⋯" button instead of the agent's status and Export, opening `menu` (the
   * Export menu's popover, so ⇧⌘E opens it) with `items`.
   */
  more?:
    | {
        menu: ReturnType<typeof usePopover>
        items: ReactNode
        exportItems?: ReactNode
        shareItems?: ReactNode
      }
    | undefined
  /** Its left edge in the Studio's px, as it moves (the switchers' pill stops short of it). */
  onLeftChange?: (left: number) => void
}) {
  const right = useViewBarRight(main, sidePanel)
  const pill = useRef<HTMLDivElement>(null)
  const leftChange = useRef(onLeftChange)
  leftChange.current = onLeftChange
  useLayoutEffect(() => {
    const element = pill.current
    const report = () => {
      const box = main.current?.getBoundingClientRect()
      const rect = element?.getBoundingClientRect()
      if (box && rect?.width) leftChange.current?.(Math.round(rect.left - box.left))
    }
    report()
    if (!element || typeof ResizeObserver !== 'function') return
    const observer = new ResizeObserver(report)
    observer.observe(element)
    if (main.current) observer.observe(main.current)
    return () => observer.disconnect()
  })
  return (
    <div
      aria-label="History, agent and export"
      className="c4a-root c4a-toolbar c4a-studio-pill c4a-studio-pill-right"
      ref={pill}
      role="toolbar"
      style={{ right }}
    >
      {history ? (
        <>
          <button
            aria-label="Undo"
            className="c4a-tool"
            data-tooltip="Undo"
            data-tooltip-keys="⌘Z"
            disabled={!history.canUndo}
            onClick={() => history.onStep('undo')}
            type="button"
          >
            <UndoIcon size={15} />
          </button>
          <button
            aria-label="Redo"
            className="c4a-tool"
            data-tooltip="Redo"
            data-tooltip-keys="⇧⌘Z"
            disabled={!history.canRedo}
            onClick={() => history.onStep('redo')}
            type="button"
          >
            <RedoIcon size={15} />
          </button>
          {SEPARATOR}
        </>
      ) : null}
      {more ? (
        <MoreMenu
          exportItems={more.exportItems}
          shareItems={more.shareItems}
          folder={folder}
          items={more.items}
          menu={more.menu}
          status={status}
        />
      ) : (
        <>
          {status === 'off' ? null : (
            <>
              <span className="c4a-studio-pill-text">
                <AgentBadge compact folder={folder} status={status} />
              </span>
              {SEPARATOR}
            </>
          )}
          {shareMenu}
          {exportMenu}
        </>
      )}
    </div>
  )
}

/**
 * The `right` that puts a pill 8 px left of the canvas's zoom pill (`.c4a-view-bar`), whose width
 * changes with its label. A side panel narrows the canvas and moves the zoom pill, so the canvas
 * is observed too.
 */
function useViewBarRight(main: RefObject<HTMLElement | null>, sidePanel: string | null) {
  const [right, setRight] = useState(160)
  useEffect(() => {
    void sidePanel
    const bar = main.current?.querySelector<HTMLElement>('.c4a-view-bar')
    if (!bar || typeof ResizeObserver !== 'function') return
    const update = () => {
      const box = main.current?.getBoundingClientRect()
      const rect = bar.getBoundingClientRect()
      if (box && rect.width) setRight(Math.round(box.right - rect.left + 8))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(bar)
    if (main.current) observer.observe(main.current)
    if (bar.offsetParent) observer.observe(bar.offsetParent)
    return () => observer.disconnect()
  }, [main, sidePanel])
  return right
}

/** A button of a status line. */
export type StatusAction = { label: string; run: () => void }

/**
 * A status, or one with a button such as Undo, or several (Show in Finder, Open): it stays
 * longer.
 */
export type Status =
  | string
  | { text: string; action: StatusAction }
  | { text: string; actions: readonly StatusAction[] }

/** How long a status line stays (errors stay until the next one). */
const STATUS_MS = 3500
const ACTION_STATUS_MS = 10_000

/** A status line at the bottom left that goes away by itself; `sticky` (an error) stays. */
export function StatusLine({
  text,
  sticky,
  at,
}: {
  text: Status | undefined
  sticky?: string | undefined
  /** When the status was set (ms): drawn again later, it shows only for the rest of its time. */
  at?: number | undefined
}) {
  const [shown, setShown] = useState<Status>()
  useEffect(() => {
    const left =
      (typeof text === 'string' ? STATUS_MS : ACTION_STATUS_MS) - (at ? Date.now() - at : 0)
    setShown(text && left > 0 ? text : undefined)
    if (!text || left <= 0) return
    const timer = setTimeout(() => setShown(undefined), left)
    return () => clearTimeout(timer)
  }, [text, at])
  const line = sticky ?? shown
  if (!line) return null
  const words = typeof line === 'string' ? line : line.text
  const actions = typeof line === 'string' ? [] : 'actions' in line ? line.actions : [line.action]
  return (
    <p aria-live="polite" className="c4a-studio-status" data-error={sticky ? true : undefined}>
      {words}
      {actions.map((action) => (
        <button
          className="c4a-studio-status-action"
          key={action.label}
          onClick={() => {
            setShown(undefined)
            action.run()
          }}
          type="button"
        >
          {action.label}
        </button>
      ))}
    </p>
  )
}

/** The bar above the page in page mode: back, the switchers, the artboard's actions, its width. */
export function PageHeader({
  switchers,
  count,
  onBack,
  onStep,
  settingsOpen,
  onToggleSettings,
  actions,
  viewport,
  onViewport,
}: {
  switchers: Switchers
  count: number
  onBack: () => void
  onStep: (by: number) => void
  settingsOpen: boolean
  onToggleSettings: () => void
  /** The artboard's header actions, as on the canvas. */
  actions: ReactNode
  viewport: CanvasViewport
  onViewport: (viewport: CanvasViewport) => void
}) {
  const divider = <span className="c4a-studio-page-divider" />
  const trigger = 'c4a-button c4a-studio-page-switcher'
  return (
    <div aria-label="Page" className="c4a-root c4a-studio-page-header" role="toolbar">
      <button
        className="c4a-button c4a-studio-page-back"
        onClick={onBack}
        title="Back to the canvas (Esc)"
        type="button"
      >
        <ArrowLeftIcon size={14} />
        <kbd className="c4a-studio-kbd">Esc</kbd>
      </button>
      {divider}
      <ProjectAndFile divider={divider} switchers={switchers} triggerClassName={trigger} />
      {divider}
      <Switcher {...switchers.artboards} triggerClassName={trigger} />
      <button
        aria-label="Previous artboard"
        className="c4a-icon-button"
        disabled={count < 2}
        onClick={() => onStep(-1)}
        title="Previous artboard"
        type="button"
      >
        <ChevronLeftIcon size={14} />
      </button>
      <button
        aria-label="Next artboard"
        className="c4a-icon-button"
        disabled={count < 2}
        onClick={() => onStep(1)}
        title="Next artboard"
        type="button"
      >
        <ChevronRightIcon size={14} />
      </button>
      <span className="c4a-studio-spacer" />
      <button
        aria-label="Artboard settings"
        aria-pressed={settingsOpen}
        className="c4a-icon-button"
        onClick={onToggleSettings}
        title="Artboard settings"
        type="button"
      >
        <SlidersIcon size={14} />
      </button>
      {actions}
      {divider}
      <div className="c4a-studio-segmented">
        <button
          aria-label="Desktop"
          aria-pressed={viewport === 'desktop'}
          onClick={() => onViewport('desktop')}
          title="Desktop width"
          type="button"
        >
          <MonitorIcon size={14} />
        </button>
        <button
          aria-label="Mobile"
          aria-pressed={viewport === 'mobile'}
          onClick={() => onViewport('mobile')}
          title="Mobile width"
          type="button"
        >
          <PhoneIcon size={14} />
        </button>
      </div>
    </div>
  )
}
